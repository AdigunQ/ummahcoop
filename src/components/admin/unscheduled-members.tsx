import Link from 'next/link'
import { AdminDataTable } from '@/components/admin/admin-data-table'
import { MemberLabel } from '@/components/admin/admin-ui'
import { formatCurrency } from '@/lib/utils'
import type { UnscheduledMember } from '@/lib/current-member-data'

function reasonFor(member: UnscheduledMember) {
  switch (member.reason) {
    case 'SAVINGS_NOT_SET': return 'Savings amount not set'
    case 'CONTRIBUTIONS_STOPPED': return 'Contributions stopped'
    case 'VOUCHER_DISABLED': return 'Excluded from vouchers'
    default: return 'First deduction: ' + new Date(member.firstReportPeriod + '-01T00:00:00Z')
      .toLocaleDateString('en-NG', { month: 'short', year: 'numeric', timeZone: 'UTC' })
  }
}

export function UnscheduledMembers({ members, canEdit = false }: {
  members: UnscheduledMember[]
  canEdit?: boolean
}) {
  if (!members.length) return null

  return (
    <details className="admin-outside">
      <summary>Outside this month&apos;s deductions ({members.length})</summary>
      <AdminDataTable
        prefix="outside"
        title="Members outside deductions"
        columns={['Member', 'Reason', ...(canEdit ? ['Profile'] : [])]}
        compact={[1]}
        rows={members.map(member => {
          const reason = reasonFor(member)
          return {
            key: member.id,
            searchText: [member.staffId, member.name, reason].join(' '),
            cells: [
              <span key="member">
                <MemberLabel name={member.name} staffId={member.staffId} />
                <span className="admin-narrow">{reason}</span>
              </span>,
              reason,
              ...(canEdit ? [
                <Link key="edit" className="admin-inline-link" href={'/dashboard/directory/' + member.id}>
                  Update member
                </Link>,
              ] : []),
            ],
            details: (
              <dl className="admin-facts">
                <div><dt>Thrift plan</dt><dd>{formatCurrency(member.monthlyContribution)}</dd></div>
                <div><dt>Special plan</dt><dd>{formatCurrency(member.specialContribution)}</dd></div>
              </dl>
            ),
          }
        })}
      />
    </details>
  )
}
