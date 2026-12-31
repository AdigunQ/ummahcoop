import { AdminHeading } from '@/components/admin/admin-ui'
import { getServerSession } from 'next-auth/next'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getCurrentMemberLiveDataset } from '@/lib/current-member-data'
import { UnscheduledMembers } from '@/components/admin/unscheduled-members'
import type { VoucherRow } from '@/lib/vouchers'
import { canAccessWithPrivileges, PRIVILEGE_CODES } from '@/lib/access'
import MemberDirectoryTable from './member-directory-table'

type SearchParams = {
  deleted?: string
  deleteError?: string
}

type DirectoryRow = VoucherRow & {
  memberId: string | null
}

function normalizeStaffId(value: string): string {
  return value.trim().replace(/\s+/g, '').toUpperCase()
}

function formatPeriodLabel(period: string): string {
  const match = period.trim().match(/^(20\d{2})-(0?[1-9]|1[0-2])$/)
  if (!match) return period

  const year = Number(match[1])
  const month = Number(match[2])
  if (!Number.isFinite(year) || !Number.isFinite(month)) return period

  return new Date(year, month - 1, 1).toLocaleDateString('en-NG', {
    month: 'short',
    year: 'numeric',
  })
}

export default async function DirectoryPage({ searchParams: searchParamsInput }: { searchParams?: Promise<SearchParams> }) {
  const searchParams = await searchParamsInput

  const session = await getServerSession(authOptions)

  if (!session?.user?.email) {
    redirect('/login')
  }

  if (
    !session.user.id ||
    !(await canAccessWithPrivileges(
      { id: session.user.id, role: session.user.role },
      PRIVILEGE_CODES.EDIT_MEMBERS
    ))
  ) {
    redirect('/dashboard')
  }

  const [liveDataset, liveMembers] = await Promise.all([
    getCurrentMemberLiveDataset(),
    prisma.user.findMany({
      where: { role: 'MEMBER' },
      orderBy: [{ staffId: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        staffId: true,
      },
    }),
  ])

  const memberIdByStaffId = new Map(
    liveMembers
      .filter((member): member is { id: string; staffId: string | null } => Boolean(member.staffId))
      .map((member) => [normalizeStaffId(member.staffId as string), member.id])
  )

  const members: DirectoryRow[] = liveDataset.rows.map((row) => ({
    ...row,
    memberId: memberIdByStaffId.get(normalizeStaffId(row.staffId)) || null,
  }))

  return (
    <div className="admin-page">
      <AdminHeading title="Member directory"
        actions={<><span>{formatPeriodLabel(liveDataset.period)}</span><Link href="/dashboard/directory/add" className="btn-primary">Add member</Link></>} />
      {searchParams?.deleted === '1' && <p className="admin-success" role="status">Member deleted.</p>}
      {searchParams?.deleteError === '1' && <p className="admin-error" role="alert">Could not delete member. Please try again.</p>}
      <MemberDirectoryTable members={members} />
      <UnscheduledMembers members={liveDataset.unscheduledMembers} canEdit />
    </div>
  )
}
