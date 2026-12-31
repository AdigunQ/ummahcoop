import type { PayrollLineType } from '@prisma/client'
import { prisma } from './prisma'
import { importedMemberRows } from './member-deduction-history'
import { firstDeductionVoucherSelection, scheduledFirstDeductionPeriod } from './member-deduction-schedule'
import { standaloneSavings, transactionCredits } from './savings-reconciliation'
import { getReconciledPayrollRepayments } from './payroll-reconciliation'
import { money, moneyView } from './money'
import { savingsPeriod } from './savings-change-policy'

const fields = {
  thriftSavings: ['Monthly Saving', 'Thrift Savings'],
  specialSavings: ['Special Saving', 'Special Savings'],
  loan: ['Loan', 'Loan Originated'],
  managementFee: ['Management Fee', 'Maintenance Fee'],
  commodity: ['Commodity', 'Commodity Requests', 'Comodity'],
  charges: ['Monthly Fee', 'Charges', 'Monthly Charges'],
  newMemberFee: ['Form Fee', 'New Member Fee', 'New Member FEE'],
}
type Field = keyof typeof fields
const columns = Object.keys(fields) as Field[]
const payrollField: Record<PayrollLineType, Field> = {
  SAVINGS: 'thriftSavings', SPECIAL_SAVINGS: 'specialSavings', MONTHLY_FEE: 'charges',
  FORM_FEE: 'newMemberFee', LOAN_REPAYMENT: 'loan', COMMODITY_REPAYMENT: 'commodity',
}
type Parts = Record<Field, number>
function empty(): Parts {
  return { thriftSavings: 0, specialSavings: 0, loan: 0, managementFee: 0, commodity: 0, charges: 0, newMemberFee: 0 }
}

function importedAmount(row: Record<string, unknown>, key: Field) {
  for (const name of fields[key]) {
    const raw = String(row[name] ?? '').replace(/[₦,\s]/g, '')
    if (!raw || raw === '-') continue
    const amount = money(raw)
    if (amount.lt(0)) throw new Error('Negative deduction requires review.')
    return amount.toNumber()
  }
  return 0
}

export async function getMemberRecords(userId: string, staffId: string | null, through = savingsPeriod()) {
  const [imports, member] = await Promise.all([
    staffId ? importedMemberRows(staffId) : [],
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        staffId: true, loanPrincipal: true, commodityPrincipal: true, loanBalance: true,
        commodityRequests: { where: { status: 'APPROVED' }, select: { adminQuotedPrice: true, preferredBudget: true } },
        vouchers: firstDeductionVoucherSelection, transactions: standaloneSavings,
        payrollLines: { where: { status: 'POSTED', cycle: { status: 'POSTED' } },
          select: { lineType: true, actualAmount: true, cycle: { select: { period: true } } } },
        payments: { where: { status: 'APPROVED' }, select: { type: true, amount: true, date: true } },
        loans: { where: { status: { in: ['APPROVED', 'COMPLETED'] } },
          select: { amount: true, balance: true, totalRepayable: true, disbursedAt: true, applicationData: true, repayments: { select: { amount: true, date: true, paymentId: true, payrollLineId: true } } } },
        commodityRepayments: { where: { payrollLineId: null }, select: { amount: true, date: true } },
      },
    }).then(moneyView),
  ])
  if (member.staffId !== staffId) throw new Error('Member identifier changed.')
  const start = scheduledFirstDeductionPeriod(member)
  const rows = new Map<string, Parts>()
  function add(period: string, field: Field, amount: number) {
    if (period > through || (start && period < start) || amount === 0) return
    const row = rows.get(period) ?? empty()
    row[field] = money(row[field]).plus(money(amount)).toNumber()
    rows.set(period, row)
  }
  for (const line of member.payrollLines) {
    if (line.actualAmount == null) throw new Error('Missing posted amount.')
    add(line.cycle.period, payrollField[line.lineType], line.actualAmount)
  }
  for (const credit of transactionCredits(member.transactions, staffId)) add(credit.period, 'thriftSavings', credit.amount)
  for (const p of member.payments) {
    const key = p.type === 'REGISTRATION' ? 'newMemberFee' : p.type === 'LOAN_REPAYMENT' ? 'loan' : 'thriftSavings'
    add(savingsPeriod(p.date), key, p.amount)
  }
  for (const p of member.commodityRepayments) add(savingsPeriod(p.date), 'commodity', p.amount)
  // New receipts point back to their source; only unlinked historical repayments
  // may need to be supplied from the facility itself.
  const legacy = new Map<string, number>()
  for (const loan of member.loans) {
    for (const p of loan.repayments) {
      if (p.paymentId || p.payrollLineId) continue
      const period = savingsPeriod(p.date)
      legacy.set(period, money(legacy.get(period) ?? 0).plus(p.amount).toNumber())
    }
  }
  for (const [period, amount] of legacy) {
    if (!rows.get(period)?.loan) add(period, 'loan', amount)
  }
  const imported = new Set<string>()
  for (const { period, row } of imports) {
    if (period > through || (start && period < start)) continue
    if (imported.has(period)) throw new Error('Duplicate monthly records. Review the ledger.')
    imported.add(period)
    const parts = rows.get(period) ?? empty()
    // A workbook and a posting can describe the same deduction. Never add both.
    for (const field of columns) {
      const amount = importedAmount(row, field)
      if (amount > 0) parts[field] = amount
    }
    rows.set(period, parts)
  }
  for (const [period, amount] of getReconciledPayrollRepayments(member.loans)) {
    if (period > through || (start && period < start)) continue
    const parts = rows.get(period) ?? empty()
    parts.loan = amount
    rows.set(period, parts)
  }
  const deductions = Array.from(rows, ([period, parts]) => ({
    ...parts, period, memberType: parts.newMemberFee > 0 ? 'NEW' : 'OLD',
    savings: money(parts.thriftSavings).plus(parts.specialSavings).toNumber(),
    total: columns.reduce((n, key) => n.plus(parts[key]), money(0)).toNumber(),
  })).filter(row => row.total > 0).sort((a, b) => a.period.localeCompare(b.period))
  return { deductions, member }
}
