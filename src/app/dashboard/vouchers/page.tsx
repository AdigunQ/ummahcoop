import { kobo, ledgerFees, ledgerStatus } from '@/components/admin/monthly-ledger'
import { AdminDataTable } from '@/components/admin/admin-data-table'
import { AdminHeading, AdminStats, MemberLabel } from '@/components/admin/admin-ui'
import Link from 'next/link'
import { getServerSession } from 'next-auth/next'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { formatCurrency } from '@/lib/utils'
import { buildVoucherDataset, resolveVoucherPeriod, VOUCHER_CUTOFF_DAY } from '@/lib/vouchers'
import { getCurrentMemberReportDataset } from '@/lib/current-member-data'
import { canAccessWithPrivileges, PRIVILEGE_CODES } from '@/lib/access'

type SearchParams = {
  period?: string
}

export default async function VouchersPage({ searchParams: searchParamsInput }: { searchParams?: Promise<SearchParams> }) {
  const searchParams = await searchParamsInput

  const session = await getServerSession(authOptions)

  if (!session?.user?.email) redirect('/login')
  if (
    !session.user.id ||
    !(await canAccessWithPrivileges(
      { id: session.user.id, role: session.user.role },
      PRIVILEGE_CODES.VIEW_FINANCE
    ))
  )
    redirect('/dashboard')

  const resolved = resolveVoucherPeriod(searchParams?.period)
  const month = resolved.start.toLocaleDateString('en-NG', { month: 'short', year: 'numeric' })
  const currentPeriod = resolveVoucherPeriod().period
  const isLivePeriod = resolved.period >= currentPeriod
  const dataset = isLivePeriod
    ? await getCurrentMemberReportDataset(resolved.period)
    : await buildVoucherDataset(resolved.period)

  const [saved, canViewMembers] = await Promise.all([
    prisma.memberDataMonth.findUnique({ where: { period: resolved.period }, select: { period: true } }),
    canAccessWithPrivileges({ id: session.user.id, role: session.user.role }, PRIVILEGE_CODES.VIEW_MEMBER_DATA),
  ])
  const status = ledgerStatus(resolved.period, currentPeriod, !!dataset.posted, !!saved)
  const fees = dataset.rows.reduce((total, row) => total + kobo(ledgerFees(row)), 0) / 100
  return (
    <div className="admin-page">
      <AdminHeading title="Deduction report"
        actions={<a className="btn-primary" href={'/api/vouchers/export?period=' + resolved.period}>Download {month} CSV</a>} />
      <form className="admin-search-form" key={resolved.period}>
        <input type="month" aria-label="Report month" defaultValue={resolved.period} name="period" required className="settings-input" />
        <button className="btn-ghost">View month</button>
        <span>{status}</span>
        {canViewMembers && <Link className="admin-inline-link" href={'/dashboard/member-data?period=' + resolved.period}>Member data</Link>}
      </form>
      <AdminStats items={[
        { label: 'Members', value: String(dataset.rows.length) },
        { label: 'Fees', value: formatCurrency(fees) },
        { label: 'Total deductions', value: formatCurrency(dataset.totals.totalSavings) },
      ]} />
      {dataset.rows.length ? <AdminDataTable title="Report preview"
        columns={['Member', 'Thrift', 'Special', 'Loan', 'Commodity', 'Fees', 'Total']}
        numeric={[1, 2, 3, 4, 5, 6]} compact={[1, 2, 3, 4, 5]}
        categories={[{ value: 'NEW', label: 'New members' }, { value: 'OLD', label: 'Existing members' }]}
        rows={dataset.rows.map(row => ({
          key: row.staffId + '-' + row.serial, category: row.memberType, searchText: row.name + ' ' + row.staffId,
          cells: [
            <MemberLabel key="member" name={row.name} staffId={row.staffId} />,
            formatCurrency(row.monthlySavings), formatCurrency(row.specialSavings), formatCurrency(row.loanAmount),
            formatCurrency(row.commodityAmount), formatCurrency(ledgerFees(row)), <strong className="ledger-amount" key="total">{formatCurrency(row.totalSavings)}</strong>,
          ],
          details: <dl className="admin-facts">
            <div><dt>Member type</dt><dd>{row.memberType === 'NEW' ? 'New' : 'Existing'}</dd></div>
            <div><dt>Total savings</dt><dd>{formatCurrency(row.monthlySavings + row.specialSavings)}</dd></div>
            <div><dt>Thrift savings</dt><dd>{formatCurrency(row.monthlySavings)}</dd></div>
            <div><dt>Special savings</dt><dd>{formatCurrency(row.specialSavings)}</dd></div>
            <div><dt>Loan repayment</dt><dd>{formatCurrency(row.loanAmount)}</dd></div>
            <div><dt>Commodity repayment</dt><dd>{formatCurrency(row.commodityAmount)}</dd></div>
            <div><dt>Monthly fee</dt><dd>{formatCurrency(row.monthlyCharges)}</dd></div>
            <div><dt>Form fee</dt><dd>{formatCurrency(row.newMemberFee)}</dd></div>
            <div><dt>Management fee</dt><dd>{formatCurrency(row.managementFee ?? 0)}</dd></div>
          </dl>,
        }))} /> : <p className="admin-empty">No deductions for this month.</p>}
      <details className="admin-form-note">
        <summary>Voucher cutoff</summary>
        <p>The cutoff is the {VOUCHER_CUTOFF_DAY}th of each month.</p>
      </details>
    </div>
  )
}
