import { moneyView } from '@/lib/money'
import { ReviewQueue } from '@/components/admin/admin-collection'
import { AdminDataTable } from '@/components/admin/admin-data-table'
import { AdminHeading, AdminStats, MemberLabel } from '@/components/admin/admin-ui'
import { getServerSession } from 'next-auth/next'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { formatCurrency, formatDate } from '@/lib/utils'
import { canAccessWithPrivileges, PRIVILEGE_CODES } from '@/lib/access'
import { getCurrentMemberLiveDataset } from '@/lib/current-member-data'
import { resolveVoucherPeriod } from '@/lib/vouchers'
import { monthlyReport } from '@/components/admin/monthly-report'

const amount = (value: number | null) => value === null ? 'Not recorded' : formatCurrency(value)

export default async function FinanceReportPage() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) redirect('/login')
  if (
    !session.user.id ||
    !(await canAccessWithPrivileges(
      { id: session.user.id, role: session.user.role },
      PRIVILEGE_CODES.VIEW_FINANCE
    ))
  ) {
    redirect('/dashboard')
  }

  const { period, start, end } = resolveVoucherPeriod()
  const date = { gte: start, lt: end }
  const [dataset, profiles] = await Promise.all([
    getCurrentMemberLiveDataset(period),
    prisma.user.findMany({
      where: { role: 'MEMBER' },
      select: {
        id: true, name: true, staffId: true, department: true,
        payments: { where: { type: 'LOAN_REPAYMENT', status: 'APPROVED', date }, select: { amount: true } },
        loans: {
          where: { OR: [
            { status: 'APPROVED', balance: { gt: 0 } },
            { status: 'COMPLETED', repayments: { some: { date } } },
          ] },
          select: {
            balance: true, monthlyPayment: true, disbursementBankName: true,
            disbursementAccountName: true, disbursementAccountNumber: true,
          },
        },
      },
    }).then(moneyView),
  ])
  const { activeSavers, loanReportRows, monthlySavingsTotal, monthlyLoanDeductionTotal } =
    monthlyReport(dataset.rows, profiles)

  return (
    <div className="admin-page">
      <AdminHeading title="Monthly report" actions={<span>{formatDate(start)} to {formatDate(new Date(end.getTime() - 1))}</span>} />
      <AdminStats items={[
        { label: 'Monthly thrift', value: formatCurrency(monthlySavingsTotal) },
        { label: 'Loan deductions', value: formatCurrency(monthlyLoanDeductionTotal) },
      ]} />
      <ReviewQueue empty="No deductions for this month." groups={[
        { value: 'thrift', title: 'Thrift savings', count: activeSavers.length, content:
          <AdminDataTable title="Thrift savings" columns={['Member', 'Department', 'Thrift']} numeric={[2]} compact={[1]}
            rows={activeSavers.map(member => ({
              key: member.id,
              searchText: [member.name, member.staffId, member.department].join(' '),
              cells: [<MemberLabel key="name" name={member.name} staffId={member.staffId} />,
                member.department || 'Not set', formatCurrency(member.monthlyContribution || 0)],
              details: <dl className="admin-facts">
                <div><dt>Department</dt><dd>{member.department || 'Not set'}</dd></div>
                <div><dt>Monthly thrift</dt><dd>{formatCurrency(member.monthlyContribution || 0)}</dd></div>
              </dl>,
            }))} /> },
        { value: 'loans', title: 'Loan repayments', count: loanReportRows.length, content:
          <AdminDataTable title="Loan repayments" columns={['Member', 'Balance', 'Monthly', 'Direct payment', 'Payroll deduction']}
            numeric={[1, 2, 3, 4]} compact={[1, 2, 3]}
            rows={loanReportRows.map(row => ({
              key: row.id,
              searchText: [row.name, row.staffId].join(' '),
              cells: [<MemberLabel key="name" name={row.name} staffId={row.staffId} />, amount(row.balance),
                amount(row.monthlyPayment), amount(row.directPaid), formatCurrency(row.deduction)],
              details: <dl className="admin-facts">
                <div><dt>Outstanding</dt><dd>{amount(row.balance)}</dd></div>
                <div><dt>Monthly repayment</dt><dd>{amount(row.monthlyPayment)}</dd></div>
                <div><dt>Direct payment</dt><dd>{amount(row.directPaid)}</dd></div>
                {row.loans.map((loan, index) => loan.disbursementAccountNumber || loan.disbursementBankName || loan.disbursementAccountName
                  ? <div key={index}><dt>Disbursement account</dt><dd>{[loan.disbursementBankName,
                    loan.disbursementAccountNumber, loan.disbursementAccountName].filter(Boolean).join(', ')}</dd></div>
                  : null)}
              </dl>,
            }))} /> },
      ]} />
    </div>
  )
}
