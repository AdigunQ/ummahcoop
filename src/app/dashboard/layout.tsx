import { getServerSession } from 'next-auth/next'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { DashboardNav } from '@/components/dashboard/nav'
import { prisma } from '@/lib/prisma'
import { getUserPrivilegeCodes } from '@/lib/access'
import { getReviewCounts, type ReviewCounts } from '@/components/dashboard/review-counts'
import { workspaceLinks } from '@/components/dashboard/workspace-links'
import './workspace-v2.css'
import './member-workspace.css'

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email

  if (!email && !session?.user?.id) {
    redirect('/login')
  }

  // Get fresh user data, but do not turn a temporary database/schema issue
  // into a failed login page when the auth session is still valid.
  type DashboardUser = {
    id: string
    name: string | null
    email: string
    staffId: string | null
    role: string
    status: string
  }

  let user: DashboardUser | null = null
  try {
    user = await prisma.user.findUnique({
      where: session?.user?.id ? { id: session.user.id } : { email: email as string },
      select: {
        id: true,
        name: true,
        email: true,
        staffId: true,
        role: true,
        status: true,
      },
    })
  } catch (error) {
    console.error('[dashboard-layout] user lookup unavailable', error)
  }

  user ||= {
    id: session.user?.id || email || 'member-session',
    name: session.user?.name || null,
    email: email || '',
    staffId: null,
    role: session.user?.role || 'MEMBER',
    status: session.user?.status || 'ACTIVE',
  }

  let privilegeCodes: string[] = []
  if (user.role === 'MEMBER') {
    try {
      privilegeCodes = await getUserPrivilegeCodes(user.id)
    } catch (error) {
      console.error('[dashboard-layout] privilege lookup unavailable', error)
    }
  }

  let adminBadges: Partial<ReviewCounts> | undefined
  if (user.role === 'ADMIN' || privilegeCodes.length) {
    try {
      const counts = await getReviewCounts()
      const groups = workspaceLinks(false, user.role === 'ADMIN' ? undefined : privilegeCodes)
      adminBadges = {}
      for (const { queue } of groups.flatMap(group => group.pages)) {
        if (queue) adminBadges[queue] = counts[queue]
      }
    } catch (error) {
      console.error('[dashboard-layout] admin badges unavailable', error)
    }
  }

  return (
    <div className="workspace shell-v2">
      <DashboardNav
        name={user.name}
        role={user.role}
        privilegeCodes={privilegeCodes}
        adminBadges={adminBadges}
      />
      <main className="workspace-main">
        <div id="workspace-content" className="workspace-content" tabIndex={-1}>
          {children}
        </div>
      </main>
    </div>
  )
}
