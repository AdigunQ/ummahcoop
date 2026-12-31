import { cache } from 'react'
import { prisma } from '@/lib/prisma'

// One request-scoped snapshot for the navigation and the overview.
export const getReviewCounts = cache(async () => {
  const [members, payments, loans, withdrawals, commodity, savings] = await Promise.all([
    prisma.user.count({ where: { role: 'MEMBER', status: 'PENDING' } }),
    prisma.payment.count({ where: { status: 'PENDING' } }),
    prisma.loan.count({ where: { status: { in: ['PENDING', 'AWAITING_DISBURSEMENT'] } } }),
    prisma.withdrawal.count({ where: { status: 'PENDING' } }),
    prisma.commodityRequest.count({ where: { status: { in: ['PENDING', 'OFFERED'] } } }),
    prisma.savingsChangeRequest.count({ where: { status: 'PENDING' } }),
  ])
  return { members, payments, loans, withdrawals, commodity, savings }
})

export type ReviewCounts = Awaited<ReturnType<typeof getReviewCounts>>
