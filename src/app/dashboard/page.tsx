import { moneyView } from '@/lib/money'
import { getServerSession } from 'next-auth/next'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { AdminOverview } from '@/components/dashboard/admin-analytics'
import {
  MemberDashboard,
  type DashboardPayment,
  type DashboardLoan,
} from '@/components/dashboard/member-dashboard'
import { getMemberStatement } from '@/lib/member-finance'
import { getUserPrivilegeCodes } from '@/lib/access'
import { canViewAdminOverview } from '@/components/admin/overview-access'
import { AdminWorkspaceStart } from '@/components/admin/workspace-start'
import { resolveContributionPlans } from '@/lib/contribution-plans'

type RecentCommodity = {
  id: string
  itemCategory: string | null
  itemModel: string | null
  notes: string | null
  status: string
  createdAt: Date
}

export default async function DashboardPage({
  searchParams: searchParamsInput,
}: {
  searchParams?: Promise<{ view?: string }>
}) {
  const searchParams = await searchParamsInput

  const session = await getServerSession(authOptions)
  const email = session?.user?.email

  if (!email) {
    redirect('/login')
  }

  if (session.user?.role === 'ADMIN') {
    return <AdminOverview />
  }

  let grantedCodes: string[] = []
  if (session.user?.id) {
    try {
      grantedCodes = await getUserPrivilegeCodes(session.user.id)
    } catch (error) {
      console.error('[dashboard] privilege lookup unavailable', error)
    }
  }

  const grantedAccessCount = grantedCodes.length
  if (grantedAccessCount > 0 && searchParams?.view !== 'member') {
    if (!canViewAdminOverview(grantedCodes)) return <AdminWorkspaceStart codes={grantedCodes} />
    return <AdminOverview privilegeCodes={grantedCodes} />
  }

  // Select only the fields this page needs so older deployments can still
  // render while additive profile migrations are being applied.
  type DashboardUser = {
    id: string
    name: string | null
    status: string
    staffId: string | null
    createdAt: Date
    balance: number
    specialBalance: number
    monthlyContribution: number | null
    specialContribution: number | null
  }

  let user: DashboardUser | null = null
  try {
    user = await prisma.user.findUnique({
      where: session.user?.id ? { id: session.user.id } : { email },
      select: {
        id: true,
        name: true,
        status: true,
        staffId: true,
        createdAt: true,
        balance: true,
        specialBalance: true,
        monthlyContribution: true,
        specialContribution: true,
      },
    }).then(moneyView)
  } catch (error) {
    console.error('[dashboard] member profile lookup unavailable', error)
    throw new Error('Your member profile is temporarily unavailable.')
  }

  if (!user) throw new Error('Your member profile could not be found.')
  ;[user] = await resolveContributionPlans([user])

  let recentPayments: DashboardPayment[] = []
  let recentLoans: DashboardLoan[] = []
  let recentCommodities: RecentCommodity[] = []
  try {
    ;[recentPayments, recentLoans, recentCommodities] = await Promise.all([
      prisma.payment.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          type: true,
          amount: true,
          date: true,
          status: true,
          createdAt: true,
        },
      }).then(moneyView),
      prisma.loan.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          purpose: true,
          duration: true,
          amount: true,
          status: true,
          createdAt: true,
        },
      }).then(moneyView),
      prisma.commodityRequest.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          itemCategory: true,
          itemModel: true,
          notes: true,
          status: true,
          createdAt: true,
        },
      }),
    ])
  } catch (error) {
    console.error('[dashboard] recent activity unavailable', error)
    throw new Error('Your recent activity is temporarily unavailable.')
  }

  const { summary: financeSummary, deductions } = await getMemberStatement(user.id, user.staffId)

  const memberProfile = {
    name: user.name,
    status: user.status,
    staffId: user.staffId,
    createdAt: user.createdAt.toISOString(),
    balance: user.balance,
    specialBalance: user.specialBalance,
    monthlyContribution: user.monthlyContribution,
    specialContribution: user.specialContribution,
  }

  return (
    <MemberDashboard
      isPrivileged={grantedAccessCount > 0}
      user={memberProfile}
      deductions={deductions.slice().reverse()}
      loanSummary={{
        approvedCount: financeSummary.loanCount,
        approvedAmount: financeSummary.loanCollected,
        paidAmount: financeSummary.loanPaid,
        charges: financeSummary.loanCharges,
        outstandingAmount: financeSummary.loanOutstanding,
        repaymentStartPeriod: financeSummary.loanRepaymentStartPeriod,
      }}
      commoditySummary={financeSummary}
      recentPayments={recentPayments}
      recentLoans={recentLoans}
      recentCommodities={recentCommodities}
    />
  )
}
