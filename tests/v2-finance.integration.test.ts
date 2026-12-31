import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { PrismaClient } from '@prisma/client'
import { loanTerms, money } from '../src/lib/money'
import { savingsPeriod } from '../src/lib/savings-change-policy'

const url = process.env.V2_TEST_DATABASE_URL
const integration = (name: string, run: () => Promise<void>) => test(name, { skip: !url }, run)
let db: PrismaClient
let review: typeof import('../src/lib/review-decisions')
let finance: typeof import('../src/lib/member-finance')
let payroll: typeof import('../src/lib/payroll')
let history: typeof import('../src/lib/verified-payroll')
let data: typeof import('../src/lib/current-member-data')
const member = { id: 'fixture', email: 'fixture@example.test', name: 'Test Account', staffId: '000012',
  status: 'ACTIVE' as const, monthlyContribution: 20000, createdAt: new Date('2025-01-02T00:00:00Z') }
const getMember = () => db.user.findUniqueOrThrow({ where: { id: member.id } })
const statement = () => finance.getMemberStatement(member.id, member.staffId)
const confirm = async (id: string) => db.payrollCycle.update({ where: { id },
  data: { status: 'FINANCE_CONFIRMED', financeConfirmedBy: 'admin', financeConfirmedAt: new Date() } })

before(async () => {
  if (!url) return
  assert.equal(url, 'postgresql://v2local@127.0.0.1:56432/ummah_v2_finance_test')
  db = new PrismaClient({ datasourceUrl: url })
  ;(globalThis as unknown as { prisma: PrismaClient }).prisma = db
  review = await import('../src/lib/review-decisions')
  finance = await import('../src/lib/member-finance')
  payroll = await import('../src/lib/payroll')
  history = await import('../src/lib/verified-payroll')
  data = await import('../src/lib/current-member-data')
})
after(async () => { if (db) await db.$disconnect() })
beforeEach(async () => {
  if (!url) return
  await db.payrollCycle.deleteMany()
  await db.memberDataMonth.deleteMany()
  await db.savingsChangeRequest.deleteMany()
  await db.user.deleteMany()
  await db.user.createMany({ data: [member,
    { id: 'admin', role: 'ADMIN', status: 'ACTIVE', email: 'admin@example.test' }] })
})

test('money validation and rounded instalments keep the last kobo', () => {
  assert.throws(() => money('1.001'))
  const { totalRepayable, monthlyPayment } = loanTerms('10000.10', 5, 3)
  assert.equal(totalRepayable.toFixed(2), '10500.11')
  assert.equal(monthlyPayment.toFixed(2), '3500.04')
  assert.equal(totalRepayable.minus(monthlyPayment.mul(2)).toFixed(2), '3500.03')
})

integration('a registration payment is not thrift, contribution or another form fee', async () => {
  const date = new Date()
  await db.voucher.create({ data: { userId: member.id, id: 'first-deduction:test', staffId: member.staffId,
    fullName: member.name, department: 'Test', monthlyDeduction: 20000, effectiveStartDate: new Date(savingsPeriod() + '-01') } })
  const payment = await db.payment.create({ data: { userId: member.id, type: 'REGISTRATION', amount: 1000, date } })
  assert.ok(await review.savePaymentDecision(payment, true, 'admin'))
  assert.equal(await review.savePaymentDecision(payment, true, 'admin'), false)
  const account = await getMember()
  assert.ok(account.balance.isZero() && account.totalContributions.isZero())
  const draft = await payroll.ensureCycleDraft(savingsPeriod())
  assert.deepEqual(draft?.lines.map(l => l.lineType).sort(), ['MONTHLY_FEE', 'SAVINGS'])
  assert.equal((await statement()).deductions[0].total, 1000)
  assert.equal((await db.transaction.findFirstOrThrow()).type, 'REGISTRATION')
  const duplicate = await db.payment.create({ data: { userId: member.id, type: 'REGISTRATION', amount: 1000, date } })
  await assert.rejects(review.savePaymentDecision(duplicate, true, 'admin'), /registration fee/)
  assert.equal(await db.transaction.count(), 1)
})

integration('a direct registration receipt removes the form fee from a draft without changing the monthly fee', async () => {
  await db.user.update({ where: { id: member.id }, data: { createdAt: new Date(savingsPeriod() + '-01') } })
  const cycle = await payroll.ensureCycleDraft(savingsPeriod())
  assert.ok(cycle?.lines.some(l => l.lineType === 'FORM_FEE'))
  const payment = await db.payment.create({ data: { userId: member.id, type: 'REGISTRATION', amount: 1000, date: new Date() } })
  await review.savePaymentDecision(payment, true, 'admin')
  const draft = await payroll.ensureCycleDraft(savingsPeriod())
  assert.equal(draft?.lines.find(l => l.lineType === 'FORM_FEE')?.status, 'EXCLUDED')
  await confirm(cycle!.id)
  await payroll.postFinanceConfirmedCycle(cycle!.id, 'admin')
  const row = (await statement()).deductions[0]
  assert.deepEqual([row.newMemberFee, row.charges, row.total], [1000, 100, 21100])
  assert.equal((await getMember()).balance.toNumber(), 20000)
})

integration('approval is not payment, repayment covers the fee exactly once and overpayment rolls back', async () => {
  await db.user.update({ where: { id: member.id }, data: { balance: 50000 } })
  const loan = await db.loan.create({ data: { userId: member.id, amount: 80000, duration: 3, purpose: 'Test' } })
  assert.ok(await review.saveLoanDecision(loan, true, 'admin'))
  assert.equal((await statement()).summary.loanOutstanding, 0)
  assert.equal(await db.transaction.count(), 0)
  await assert.rejects(review.confirmLoanDisbursement(loan.id, 'admin', ''))
  const results = await Promise.allSettled([1, 2].map(() => review.confirmLoanDisbursement(loan.id, 'admin', 'LOCAL-001')))
  assert.equal(results.filter(r => r.status === 'fulfilled' && r.value).length, 1)
  assert.equal(await db.transaction.count(), 1)
  assert.equal((await statement()).summary.loanOutstanding, 84000)
  const pay = (amount: number) => db.payment.create({ data: { userId: member.id, amount, type: 'LOAN_REPAYMENT', date: new Date() } })
  const big = await pay(84000.01)
  await assert.rejects(review.savePaymentDecision(big, true, 'admin'))
  assert.equal((await db.payment.findUniqueOrThrow({ where: { id: big.id } })).status, 'PENDING')
  await review.savePaymentDecision(await pay(28000.01), true, 'admin')
  assert.equal((await statement()).summary.loanPaid, 28000.01)
  assert.equal((await getMember()).loanBalance.toNumber(), 55999.99)
  await review.savePaymentDecision(await pay(55999.99), true, 'admin')
  assert.equal((await db.loan.findUniqueOrThrow({ where: { id: loan.id } })).status, 'COMPLETED')
  assert.equal((await statement()).summary.loanOutstanding, 0)
  assert.equal((await statement()).summary.loanPaid, 84000)
  assert.ok((await getMember()).loanBalance.eq(0))
})

integration('six months and thrift-only limit are checked again at funding', async () => {
  const update = (values: { balance?: number; specialBalance?: number; createdAt?: Date }) =>
    db.user.update({ where: { id: member.id }, data: values })
  const loan = await db.loan.create({ data: { userId: member.id, amount: 80000, duration: 3, purpose: 'Test' } })
  await update({ balance: 39999.99, specialBalance: 100000 })
  await assert.rejects(review.saveLoanDecision(loan, true, 'admin'))
  await update({ balance: 40000, createdAt: new Date() })
  await assert.rejects(review.saveLoanDecision(loan, true, 'admin'))
  await update({ createdAt: member.createdAt })
  await review.saveLoanDecision(loan, true, 'admin')
  await update({ balance: 20000 })
  await assert.rejects(review.confirmLoanDisbursement(loan.id, 'admin', 'TEST-004'))
  assert.equal(await db.transaction.count(), 0)
})

integration('historical mixed deductions reconcile the six components once, not before confirmation', async () => {
  const date = new Date('2026-02-01')
  await db.voucher.create({ data: { id: 'first-deduction:test', userId: member.id, staffId: member.staffId,
    department: 'Test', fullName: member.name, monthlyDeduction: 30000, effectiveStartDate: date } })
  await db.user.update({ where: { id: member.id }, data: { specialContribution: 10000, loanBalance: 5000 } })
  await db.loan.create({ data: { userId: member.id, purpose: 'Test', amount: 10000, duration: 2, balance: 5000,
    monthlyPayment: 5000, status: 'APPROVED', approvedAt: date } })
  await db.commodityRequest.create({ data: { userId: member.id, itemCategory: 'Test', itemModel: 'Sample',
    preferredBudget: 7500, preferredMonths: 3, adminQuotedPrice: 7500, adminMonthlyRepayment: 2500, reviewedAt: date, status: 'APPROVED' } })
  const input = history.verifiedHeader + '\n000012\tTest Account\t2026-02\tLOCAL-1\t20000\t10000\t100\t1000\t5000\t2500\t38600'
  await assert.rejects(history.prepareVerifiedPayroll('admin', input.replace('38600', '38500')), /gross/)
  await assert.rejects(history.prepareVerifiedPayroll(member.id, input), /Admin/)
  await history.prepareVerifiedPayroll('admin', input)
  await assert.rejects(history.prepareVerifiedPayroll('admin', input), /already/)
  const cycle = await db.payrollCycle.findFirstOrThrow()
  assert.equal((await statement()).deductions.length, 0)
  assert.equal(await payroll.postFinanceConfirmedCycle(cycle.id, 'admin'), false)
  await confirm(cycle.id)
  assert.ok(await payroll.postFinanceConfirmedCycle(cycle.id, 'admin'))
  assert.equal(await payroll.postFinanceConfirmedCycle(cycle.id, 'admin'), false)
  const user = await getMember()
  assert.deepEqual([user.balance, user.specialBalance, user.totalContributions, user.loanBalance].map(Number), [20000, 10000, 30000, 0])
  const { deductions, summary } = await statement()
  assert.deepEqual(deductions, [{ period: '2026-02', memberType: 'NEW', thriftSavings: 20000, specialSavings: 10000,
    savings: 30000, loan: 5000, commodity: 2500, managementFee: 0, charges: 100, newMemberFee: 1000, total: 38600 }])
  assert.equal(summary.commodityOutstanding, 5000)
  assert.equal(summary.loanOutstanding, 0)
  await db.user.update({ where: { id: member.id }, data: { monthlyContribution: 50000 } })
  const report = await data.getCurrentMemberReportDataset('2026-02')
  assert.equal(report.rows[0].totalSavings, 38600)
  assert.equal(report.rows[0].monthlySavings, 20000)
  assert.equal(report.rows[0].commodityAmount, 2500)
  assert.equal(await db.transaction.count(), 6)
})

integration('statement uses the confirmed month, exact Staff ID and actual components, not formulas or projections', async () => {
  await db.voucher.create({ data: { id: 'first-deduction:test', userId: member.id, staffId: member.staffId,
    fullName: member.name, department: 'Test', effectiveStartDate: new Date('2026-04-01'), monthlyDeduction: 20000 } })
  for (const period of ['2026-03', '2026-04']) await db.memberDataMonth.create({ data: {
    period, label: period, columns: [], rowCount: 2, rows: [
      { 'Staff ID': '12', Loan: 88888 },
      { 'Employee No.': member.staffId, 'Monthly Saving': '20,000', Loan: 4000, Commodity: 700,
        'Monthly Fee': 100, 'Management Fee': 200, Total: 9999999 },
    ],
  } })
  await db.commodityRepayment.create({ data: { userId: member.id, amount: 700, date: new Date('2026-04-02') } })
  await db.commodityRepayment.create({ data: { userId: member.id, amount: 500, date: new Date('2026-05-02') } })
  await payroll.ensureCycleDraft('2026-06')
  const { deductions, summary } = await statement()
  assert.deepEqual(deductions.map(r => [r.period, r.total]), [['2026-04', 25000], ['2026-05', 500]])
  assert.equal(summary.commodityPaid, 1200)
  assert.equal(summary.loanPaid, 4000)
  assert.equal((await data.getCurrentMemberLiveDataset('2026-04')).rows.find(row => row.staffId === member.staffId)?.managementFee, 200)
})

integration('failed payroll repayment atomically leaves every line, debt and savings untouched', async () => {
  await db.user.update({ where: { id: member.id }, data: { loanBalance: 5000 } })
  await db.loan.create({ data: { userId: member.id, purpose: 'Test', amount: 5000, duration: 1, balance: 5000,
    monthlyPayment: 5000, status: 'APPROVED', approvedAt: new Date('2026-02-01') } })
  const cycle = (await payroll.ensureCycleDraft('2026-05'))!
  await db.payrollLine.updateMany({ where: { lineType: 'LOAN_REPAYMENT' }, data: { actualAmount: 5000.01 } })
  await confirm(cycle.id)
  await assert.rejects(payroll.postFinanceConfirmedCycle(cycle.id, 'admin'), /outstanding/)
  assert.equal((await db.payrollCycle.findFirstOrThrow()).status, 'FINANCE_CONFIRMED')
  assert.equal(await db.transaction.count(), 0)
  assert.equal(await db.payrollLine.count({ where: { status: 'POSTED' } }), 0)
  assert.ok((await getMember()).balance.isZero())
})
