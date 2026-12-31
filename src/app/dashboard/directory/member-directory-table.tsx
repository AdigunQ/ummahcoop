'use client'

import Link from 'next/link'
import { formatCurrency } from '@/lib/utils'
import type { VoucherRow } from '@/lib/vouchers'
import { AdminDataTable } from '@/components/admin/admin-data-table'

type DirectoryRow = VoucherRow & { memberId: string | null }

export default function MemberDirectoryTable({ members }: { members: DirectoryRow[] }) {
  return (
    <AdminDataTable
      title="Member directory"
      categories={[{ value: 'NEW', label: 'New members' }, { value: 'OLD', label: 'Existing members' }]}
      columns={['Member', 'Type', 'Thrift', 'Special', 'Fees', 'Total deductions']}
      numeric={[2, 3, 4, 5]}
      compact={[1, 2, 3, 4]}
      rows={members.map(member => {
        const href = member.memberId ? '/dashboard/directory/' + member.memberId : undefined
        const identity = <><strong>{member.name || 'Unnamed member'}</strong><span>{member.staffId || 'Not set'}</span></>
        return {
          key: member.staffId + '-' + member.serial,
          searchText: member.name + ' ' + member.staffId,
          category: member.memberType,
          href,
          cells: [
            href ? <Link key="member" href={href} className="admin-identity">{identity}</Link>
              : <span key="member" className="admin-identity">{identity}<small>Not linked</small></span>,
            member.memberType === 'NEW' ? 'New' : 'Existing',
            formatCurrency(member.monthlySavings),
            formatCurrency(member.specialSavings),
            formatCurrency(member.monthlyCharges + member.newMemberFee + (member.managementFee ?? 0)),
            <strong key="total">{formatCurrency(member.totalSavings)}</strong>,
          ],
        }
      })}
    />
  )
}
