import { PayrollLineType, PayrollLineStatus, type Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { scheduledFirstDeductionPeriod, firstDeductionVoucherSelection } from '@/lib/member-deduction-schedule'
import { firstVoucherPeriodForCreatedAt } from '@/lib/vouchers'
import { indexImportedThrift, standaloneSavings, transactionCredits } from '@/lib/savings-reconciliation'
import { savingsPeriod } from '@/lib/savings-change-policy'
import { money, moneyView } from './money'
import { repayCommodity, repayLoan } from './repayments'
import { calculateMemberFees } from './member-fees'
import { scheduledFirstDeductionFormFee } from './member-deduction-schedule'
import { resolveContributionPlans } from '@/lib/contribution-plans'
import { lockContributionPeriod } from '@/lib/contribution-period-lock'

type DraftLine = {
  cycleId: string
  userId: string
  loanId?: string
  commodityRequestId?: string
  lineType: PayrollLineType
  expectedAmount: number
  actualAmount: number
  reason?: string
}

export function getPeriodForDate(date: Date): string {
  return savingsPeriod(date)
}

export function getMonthRange(period: string) {
  const [year, month] = period.split('-').map(Number)
  const start = new Date(Date.UTC(year, month - 1, 1, -1))
  const end = new Date(Date.UTC(year, month, 1, -1))
  return { start, end }
}

export const lineLabels: Record<PayrollLineType, string> = {
  SAVINGS: 'Thrift savings', SPECIAL_SAVINGS: 'Special savings', MONTHLY_FEE: 'Monthly fee',
  FORM_FEE: 'Form fee', LOAN_REPAYMENT: 'Loan repayment', COMMODITY_REPAYMENT: 'Commodity repayment',
}

function itemKey(line: Pick<DraftLine, 'userId' | 'lineType'> & { loanId?: string | null; commodityRequestId?: string | null }) {
  return [line.userId, line.lineType, line.loanId ?? line.commodityRequestId].join(':')
}

export async function buildDraftLines(cycleId: string, period: string, db: Prisma.TransactionClient): Promise<DraftLine[]> {
  const { start, end } = getMonthRange(period)
  const [members, snapshot, corrections, payments, loans, commodities] = await Promise.all([
    db.user.findMany({
      where: { role: 'MEMBER', status: 'ACTIVE', voucherEnabled: true },
      select: { id: true, staffId: true, monthlyContribution: true, specialContribution: true,
        createdAt: true, vouchers: firstDeductionVoucherSelection },
    }).then(moneyView),
    db.memberDataMonth.findUnique({ where: { period }, select: { rows: true, period: true } }),
    db.transaction.findMany({
      where: { ...standaloneSavings.where, reference: { contains: ':' + period + ':' } },
      select: { ...standaloneSavings.select, userId: true, user: { select: { staffId: true } } },
    }).then(moneyView),
    db.payment.findMany({
      where: { status: 'APPROVED', OR: [{ date: { gte: start, lt: end } }, { type: 'REGISTRATION' }] },
      select: { userId: true, type: true, amount: true },
    }),
    db.loan.findMany({
      where: { status: 'APPROVED', balance: { gt: 0 }, OR: [
        { disbursedAt: { lt: end } }, { disbursedAt: null, approvedAt: { lt: end } },
        { disbursedAt: null, approvedAt: null, createdAt: { lt: end } },
      ] },
      select: { id: true, userId: true, monthlyPayment: true, balance: true },
    }),
    db.commodityRequest.findMany({
      where: { status: 'APPROVED', adminMonthlyRepayment: { gt: 0 }, OR: [
        { reviewedAt: { lt: end } }, { reviewedAt: null, createdAt: { lt: end } },
      ] },
      select: { id: true, userId: true, adminMonthlyRepayment: true, adminQuotedPrice: true,
        repayments: { select: { amount: true, date: true } } },
    }),
  ])
  const imports = indexImportedThrift(snapshot ? [snapshot] : [])
  const alreadySaved = new Set<string>()
  const registrationPaid = new Set<string>()
  const direct = new Map<string, Prisma.Decimal>()
  for (const p of payments) {
    if (p.type === 'REGISTRATION') registrationPaid.add(p.userId)
    else if (p.type === 'LOAN_REPAYMENT') direct.set(p.userId, (direct.get(p.userId) ?? money(0)).plus(p.amount))
    else alreadySaved.add(p.userId)
  }
  for (const entry of corrections) {
    if (transactionCredits([entry], entry.user.staffId).some(c => c.period === period)) alreadySaved.add(entry.userId)
  }
  const lines: DraftLine[] = []
  const eligible = new Set<string>()
  const add = (userId: string, lineType: PayrollLineType, amount: number, extra?: Partial<DraftLine>) => {
    if (amount > 0) lines.push({ cycleId, userId, lineType, expectedAmount: amount, actualAmount: amount, ...extra })
  }
  for (const member of await resolveContributionPlans(members, period, db)) {
    const first = scheduledFirstDeductionPeriod(member) ?? firstVoucherPeriodForCreatedAt(member.createdAt)
    if (period < first || imports.has((member.staffId || '').replace(/\s/g, '').toUpperCase())) continue
    eligible.add(member.id)
    if (alreadySaved.has(member.id)) continue
    const special = member.specialContribution ?? 0
    const thrift = member.monthlyContribution ?? 0
    if (thrift <= 0 && special <= 0) continue
    const firstFee = first === period && scheduledFirstDeductionFormFee(member) !== 0 && !registrationPaid.has(member.id)
    const fees = calculateMemberFees(firstFee)
    add(member.id, 'SAVINGS', thrift)
    add(member.id, 'SPECIAL_SAVINGS', special)
    add(member.id, 'MONTHLY_FEE', fees.monthlyCharges)
    add(member.id, 'FORM_FEE', fees.newMemberFee)
  }
  for (const loan of loans) {
    if (!eligible.has(loan.userId) || !loan.monthlyPayment) continue
    const unpaid = loan.monthlyPayment.minus(direct.get(loan.userId) ?? 0)
    add(loan.userId, 'LOAN_REPAYMENT', Math.min(unpaid.toNumber(), loan.balance.toNumber()), { loanId: loan.id })
  }
  for (const request of commodities) {
    if (!eligible.has(request.userId) || !request.adminQuotedPrice || !request.adminMonthlyRepayment) continue
    let balance = request.adminQuotedPrice
    let due = request.adminMonthlyRepayment
    for (const payment of request.repayments) {
      balance = balance.minus(payment.amount)
      if (payment.date >= start && payment.date < end) due = due.minus(payment.amount)
    }
    add(request.userId, 'COMMODITY_REPAYMENT', Math.min(due.toNumber(), balance.toNumber()), { commodityRequestId: request.id })
  }
  return lines
}

export async function ensureCycleDraft(period: string, options: { historicalReview?: boolean } = {}) {
  return prisma.$transaction(async tx => {
    await lockContributionPeriod(tx, period)
    const cycle = await tx.payrollCycle.upsert({
      where: { period },
      update: {},
      create: { period, status: 'DRAFT' },
    })

    const existingLineCount = await tx.payrollLine.count({ where: { cycleId: cycle.id } })
    if (cycle.status === 'DRAFT' && existingLineCount === 0) {
      const lines = await buildDraftLines(cycle.id, period, tx)
      if (lines.length > 0) {
        await tx.payrollLine.createMany({
          data: options.historicalReview ? lines.map(line => ({
            ...line, actualAmount: 0, status: PayrollLineStatus.EXCLUDED,
            reason: 'Historical review: verify actual amount against payroll before including.',
          })) : lines,
        })
      }
    }

    return tx.payrollCycle.findUnique({
      where: { id: cycle.id },
      include: {
        lines: {
          where: { status: { in: ['PENDING', 'EXCLUDED'] } },
          include: { loan: true },
        },
      },
    })
  }, { isolationLevel: 'ReadCommitted', timeout: 15000 })
}

export async function postFinanceConfirmedCycle(cycleId: string, actor: string) {
  return prisma.$transaction(async tx => {
    // Claim once inside the same transaction as all ledger and balance updates.
    const now = new Date()
    const target = await tx.payrollCycle.findUnique({ where: { id: cycleId }, select: { period: true } })
    if (!target) return false
    await lockContributionPeriod(tx, target.period)
    const claim = await tx.payrollCycle.updateMany({
      where: { id: cycleId, status: 'FINANCE_CONFIRMED', period: { lte: savingsPeriod(now) },
        financeConfirmedBy: { not: 'SYSTEM_AUTO' } },
      data: { status: 'POSTED', postedBy: actor, postedAt: now },
    })
    if (!claim.count) return false
    const cycle = await tx.payrollCycle.findUniqueOrThrow({
      where: { id: cycleId }, include: { lines: { where: { status: 'PENDING' } } },
    })
    const due = new Map((await buildDraftLines(cycleId, cycle.period, tx)).map(row => [itemKey(row), row]))
    const seen = new Set<string>()
    for (const line of cycle.lines) {
      const key = itemKey(line)
      if (seen.has(key)) throw new Error('Duplicate payroll line. Review before posting.')
      seen.add(key)
      const amount = money(line.actualAmount ?? line.expectedAmount)
      const current = due.get(key)
      if (amount.lt(0)) throw new Error('Negative payroll deduction.')
      if (amount.isZero() || !current) {
        if (!current && !amount.isZero() && (line.loanId || line.commodityRequestId)) {
          throw new Error('Repayment schedule changed. Review before posting.')
        }
        await tx.payrollLine.update({ where: { id: line.id }, data: { status: 'EXCLUDED',
          reason: !current ? 'Already credited or no longer scheduled; not posted.' : 'Zero deduction.' } })
        continue
      }
      if (line.expectedAmount.cmp(current.expectedAmount) !== 0 ||
          (['MONTHLY_FEE', 'FORM_FEE'].includes(line.lineType) && !amount.eq(current.expectedAmount))) {
        throw new Error('Expected deduction changed. Review before posting.')
      }
      const date = new Date(Math.min(now.valueOf(), getMonthRange(cycle.period).end.valueOf() - 1))
      const common = { userId: line.userId, amount, date, payrollLineId: line.id }
      if (line.lineType === 'LOAN_REPAYMENT') {
        if (!line.loanId) throw new Error('Missing loan.')
        await repayLoan(tx, { ...common, loanId: line.loanId })
      } else if (line.lineType === 'COMMODITY_REPAYMENT') {
        if (!line.commodityRequestId) throw new Error('Missing commodity.')
        await repayCommodity(tx, { ...common, commodityRequestId: line.commodityRequestId })
      } else if (line.lineType === 'SAVINGS' || line.lineType === 'SPECIAL_SAVINGS') {
        const bucket = line.lineType === 'SAVINGS' ? 'balance' : 'specialBalance'
        await tx.user.update({ where: { id: line.userId }, data: {
          [bucket]: { increment: amount }, totalContributions: { increment: amount },
        } })
      }
      await tx.transaction.create({ data: {
        userId: line.userId, amount, status: 'COMPLETED', reference: 'payroll:' + cycle.period + ':' + line.id,
        type: line.lineType === 'SAVINGS' ? 'CONTRIBUTION' : line.lineType === 'FORM_FEE' ? 'REGISTRATION' : line.lineType,
        description: lineLabels[line.lineType] + ' for ' + cycle.period + '.',
      } })
      await tx.payrollLine.update({ where: { id: line.id }, data: {
        status: PayrollLineStatus.POSTED, postedAt: now, actualAmount: amount,
      } })
    }
    return true
  }, { timeout: 60000, isolationLevel: 'Serializable' }).catch(async error => {
    // A simultaneous run may have taken its serializable snapshot before the
    // period lock was released. Only a committed posting counts as success.
    if (error.code === 'P2034') {
      const current = await prisma.payrollCycle.findUnique({ where: { id: cycleId }, select: { status: true } })
      if (current?.status === 'POSTED') return false
    }
    throw error
  })
}

export async function autoPostMonthEndIfDue(now = new Date()) {
  // A date or dashboard visit is not evidence of payroll settlement.
  const period = savingsPeriod(now)
  const cycle = await prisma.payrollCycle.findFirst({
    where: { status: 'FINANCE_CONFIRMED', period: { lte: period }, financeConfirmedBy: { not: 'SYSTEM_AUTO' } },
    orderBy: { period: 'asc' },
    select: { id: true },
  })
  if (!cycle) return { ran: false, reason: 'not_finance_confirmed' as const }
  const posted = await postFinanceConfirmedCycle(cycle.id, 'SYSTEM_AUTO')
  return { ran: posted, reason: posted ? 'posted' as const : 'already_posted' as const }
}
