import { normalizeStaffId } from '@/lib/staff-id'
import { AdminHeading, AdminStats } from '@/components/admin/admin-ui'
import { getServerSession } from 'next-auth/next'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { formatCurrency, formatPeriodLabel } from '@/lib/utils'
import { getCurrentMemberLiveDataset } from '@/lib/current-member-data'
import { UnscheduledMembers } from '@/components/admin/unscheduled-members'
import { memberDeductionSummary } from '@/lib/member-deduction-summary'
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

  const savingsPool = members.reduce(
    (sum, member) => sum + member.monthlySavings + member.specialSavings,
    0
  )
  const liveLabel = formatPeriodLabel(liveDataset.period)

  return (
    <div className="admin-page">
      <AdminHeading
        section="Members & data"
        title="Member directory"
        description={'Profiles and contribution plans for ' + liveLabel + '.'}
        actions={
          <Link href="/dashboard/directory/add" className="btn-primary">
            Add member
          </Link>
        }
      />
      <UnscheduledMembers members={liveDataset.unscheduledMembers} canEdit />
      {searchParams?.deleted === '1' && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          Member deleted successfully.
        </div>
      )}

      {searchParams?.deleteError === '1' && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Could not delete member. Please try again.
        </div>
      )}

      <AdminStats
        items={[
          {
            label: 'Current members',
            value: String(members.length + liveDataset.unscheduledMembers.length),
            note: liveDataset.unscheduledMembers.length
              ? memberDeductionSummary(members.length, liveDataset.unscheduledMembers) : undefined,
          },
          {
            label: 'Thrift savers',
            value: String(members.filter((m) => m.monthlySavings > 0).length),
          },
          {
            label: 'Special savers',
            value: String(members.filter((m) => m.specialSavings > 0).length),
          },
          { label: 'Monthly savings', value: formatCurrency(savingsPool) },
        ]}
      />
      <MemberDirectoryTable members={members} />
    </div>
  )
}
