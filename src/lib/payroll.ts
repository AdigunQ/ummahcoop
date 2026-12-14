import { PayrollLineType, PayrollLineStatus, type Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { scheduledFirstDeductionPeriod, firstDeductionVoucherSelection } from '@/lib/member-deduction-schedule'
import { firstVoucherPeriodForCreatedAt } from '@/lib/vouchers'
import { indexImportedThrift, standaloneSavings, transactionCredits } from '@/lib/savings-reconciliation'
import { savingsPeriod } from '@/lib/savings-change-policy'
import { generateReference } from '@/lib/utils'
import { resolveContributionPlans } from '@/lib/contribution-plans'
import { lockContributionPeriod } from '@/lib/contribution-period-lock'

type DraftLine = {
  cycleId: string
  userId: string
  loanId?: string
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

async function creditedSavings(db: Prisma.TransactionClient, period: string) {
  const snapshot = await db.memberDataMonth.findUnique({ where: { period }, select: { rows: true, period: true } })
  const imports = indexImportedThrift(snapshot ? [snapshot] : [])
  const { start, end } = getMonthRange(period)
  const payments = await db.payment.findMany({
    where: {
      status: 'APPROVED', type: { in: ['CONTRIBUTION', 'SAVINGS'] },
      date: { gte: start, lt: end },
    },
    select: { userId: true },
  })
  const paid = new Set(payments.map(p => p.userId))
  const entries = await db.transaction.findMany({
    where: { ...standaloneSavings.where, reference: { contains: ':' + period + ':' } },
    select: { ...standaloneSavings.select, userId: true, user: { select: { staffId: true } } },
  })
  for (const entry of entries) {
    if (transactionCredits([entry], entry.user.staffId).some(c => c.period === period)) paid.add(entry.userId)
  }
  return (user: { id: string; staffId: string | null }) =>
    paid.has(user.id) || imports.has((user.staffId || '').replace(/\s/g, '').toUpperCase())
}

async function buildDraftLines(cycleId: string, period: string, db: Prisma.TransactionClient): Promise<DraftLine[]> {
  const { start, end } = getMonthRange(period)

  const [storedSavers, activeLoans, directRepayments] = await Promise.all([
    db.user.findMany({
      where: {
        role: 'MEMBER',
        status: 'ACTIVE',
        voucherEnabled: true,
      },
      select: { id: true, staffId: true, monthlyContribution: true, createdAt: true, vouchers: firstDeductionVoucherSelection },
    }),
    db.loan.findMany({
      where: { status: 'APPROVED', balance: { gt: 0 } },
      select: { id: true, userId: true, monthlyPayment: true, balance: true },
    }),
    db.payment.findMany({
      where: {
        type: 'LOAN_REPAYMENT',
        status: 'APPROVED',
        date: { gte: start, lt: end },
      },
      select: { userId: true, amount: true },
    }),
  ])
  const savers = await resolveContributionPlans(storedSavers, period, db)

  const directByUser = new Map<string, number>()
  for (const row of directRepayments) {
    directByUser.set(row.userId, (directByUser.get(row.userId) || 0) + row.amount)
  }

  const existing = await creditedSavings(db, period)
  const lines: DraftLine[] = []

  for (const saver of savers) {
    const first = scheduledFirstDeductionPeriod(saver) ?? firstVoucherPeriodForCreatedAt(saver.createdAt)
    if (period < first || existing(saver)) continue
    const amount = saver.monthlyContribution || 0
    if (amount <= 0) continue
    lines.push({
      cycleId,
      userId: saver.id,
      lineType: 'SAVINGS',
      expectedAmount: amount,
      actualAmount: amount,
    })
  }

  for (const loan of activeLoans) {
    const scheduled = Math.min(loan.monthlyPayment || 0, loan.balance)
    const directPaid = directByUser.get(loan.userId) || 0
    const due = Math.max(0, scheduled - directPaid)
    if (due <= 0) continue

    lines.push({
      cycleId,
      userId: loan.userId,
      loanId: loan.id,
      lineType: 'LOAN_REPAYMENT',
      expectedAmount: due,
      actualAmount: due,
      reason: directPaid > 0 ? `Adjusted for direct repayment (${directPaid}).` : undefined,
    })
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
      where: { id: cycleId },
      include: { lines: { where: { status: 'PENDING' }, include: {
        loan: true, user: { select: { id: true, staffId: true } },
      } } },
    })
    const existing = await creditedSavings(tx, cycle.period)
    const credited = new Set<string>()
    for (const line of cycle.lines) {
      const amount = Math.max(0, line.actualAmount ?? line.expectedAmount)
      if (amount <= 0) {
        await tx.payrollLine.update({
          where: { id: line.id },
          data: { status: 'EXCLUDED' },
        })
        continue
      }

      if (line.lineType === 'SAVINGS') {
        if (existing(line.user) || credited.has(line.userId)) {
          await tx.payrollLine.update({
            where: { id: line.id },
            data: { status: 'EXCLUDED', reason: 'Existing savings entry for this month. Review before adjusting.' },
          })
          continue
        }
        credited.add(line.userId)
        await tx.user.update({
          where: { id: line.userId },
          data: {
            balance: { increment: amount },
            totalContributions: { increment: amount },
          },
        })

        await tx.transaction.create({
          data: {
            userId: line.userId,
            type: 'CONTRIBUTION',
            amount,
            status: 'COMPLETED',
            reference: generateReference(),
            description: `Monthly savings payroll posting (${cycle.period}).`,
          },
        })
      } else if (line.lineType === 'LOAN_REPAYMENT' && line.loan) {
        const repay = Math.min(amount, line.loan.balance)
        if (repay > 0) {
          const nextLoanBalance = Math.max(0, line.loan.balance - repay)
          await tx.loan.update({
            where: { id: line.loan.id },
            data: {
              balance: nextLoanBalance,
              status: nextLoanBalance <= 0 ? 'COMPLETED' : line.loan.status,
            },
          })

          await tx.repayment.create({
            data: { loanId: line.loan.id, amount: repay, date: now },
          })

          const user = await tx.user.findUnique({
            where: { id: line.userId },
            select: { loanBalance: true },
          })

          await tx.user.update({
            where: { id: line.userId },
            data: { loanBalance: Math.max(0, (user?.loanBalance || 0) - repay) },
          })

          await tx.transaction.create({
            data: {
              userId: line.userId,
              type: 'LOAN_REPAYMENT',
              amount: repay,
              status: 'COMPLETED',
              reference: generateReference(),
              description: `Monthly loan payroll repayment posting (${cycle.period}).`,
            },
          })
        }
      }

      await tx.payrollLine.update({
        where: { id: line.id },
        data: {
          status: PayrollLineStatus.POSTED,
          postedAt: now,
          actualAmount: amount,
        },
      })
    }

    return true
  }, { timeout: 60000 })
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
