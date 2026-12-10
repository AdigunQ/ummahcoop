import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { savingsPeriod, savingsPlanName } from '@/lib/savings-change-policy'
import { ADMIN_CONTRIBUTION_PLAN_PREFIX, administrativeContributionPlan } from '@/lib/member-deduction-schedule'

type PlanDatabase = Pick<Prisma.TransactionClient, 'savingsChangeRequest' | 'voucher'>
type ApprovedSavingsPlan = { requestedThrift: number; requestedSpecial: number; contributionsStopped?: boolean }

export async function getApprovedSavingsPlans(
  period: string,
  userIds?: string[],
  afterPeriod?: string,
  db: PlanDatabase = prisma
) {
  if (userIds?.length === 0) return new Map<string, ApprovedSavingsPlan>()
  const changes = await db.savingsChangeRequest.findMany({
    where: {
      status: 'APPROVED',
      ...(userIds ? { userId: { in: userIds } } : {}),
      effectivePeriod: { lte: period, ...(afterPeriod ? { gt: afterPeriod } : {}) },
    },
    orderBy: [{ effectivePeriod: 'desc' }, { reviewedAt: 'desc' }],
    select: { userId: true, requestedThrift: true, requestedSpecial: true, effectivePeriod: true, reviewedAt: true },
  })
  const [year, month] = period.split('-').map(Number)
  const after = afterPeriod?.split('-').map(Number)
  const schedules = await db.voucher.findMany({
    where: {
      id: { startsWith: ADMIN_CONTRIBUTION_PLAN_PREFIX },
      ...(userIds ? { userId: { in: userIds } } : {}),
      effectiveStartDate: {
        lt: new Date(Date.UTC(year, month, 1)),
        ...(after ? { gte: new Date(Date.UTC(after[0], after[1], 1)) } : {}),
      },
    },
    select: { userId: true, notes: true, effectiveStartDate: true, generatedAt: true },
  })
  // A stopped contribution plan is an administrative schedule, not a member
  // savings-change request, whose positive-plan safeguard remains in force.
  const datedPlans = [
    ...changes.map(change => ({ ...change, contributionsStopped: false, period: change.effectivePeriod || '', timestamp: change.reviewedAt?.valueOf() || 0 })),
    ...schedules.map(schedule => ({ userId: schedule.userId, ...administrativeContributionPlan(schedule.notes),
      period: schedule.effectiveStartDate.toISOString().slice(0, 7), timestamp: schedule.generatedAt.valueOf() })),
  ].sort((left, right) => right.period.localeCompare(left.period) || right.timestamp - left.timestamp)
  const plans = new Map<string, ApprovedSavingsPlan>()
  for (const plan of datedPlans) if (!plans.has(plan.userId)) {
    plans.set(plan.userId, { requestedThrift: plan.requestedThrift, requestedSpecial: plan.requestedSpecial, contributionsStopped: plan.contributionsStopped })
  }
  return plans
}

export async function resolveContributionPlans<T extends { id: string; monthlyContribution?: number | null; specialContribution?: number | null }>(
  members: T[], period = savingsPeriod(), db: PlanDatabase = prisma
): Promise<T[]> {
  const plans = await getApprovedSavingsPlans(period, members.map(member => member.id), undefined, db)
  return members.map(member => {
    const plan = plans.get(member.id)
    return plan ? { ...member, monthlyContribution: plan.requestedThrift, specialContribution: plan.requestedSpecial,
      savingsPlan: savingsPlanName(plan.requestedThrift, plan.requestedSpecial) } : member
  })
}
