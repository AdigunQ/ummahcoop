import { moneyView } from '@/lib/money'
import { DetailRows } from '@/components/member/account-ui'
import { AdminHeading } from '@/components/admin/admin-ui'
import { AdminCollection, AdminReviewItem, AdminSubmit, ReviewQueue } from '@/components/admin/admin-collection'
import { getServerSession } from 'next-auth/next'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { formatCurrency, formatDateTime, formatDate } from '@/lib/utils'
import { LOAN_REQUEST_POLICY, getLoanLimit, hasLoanTenureElapsed, sanitizeLoanApplicationData } from '@/lib/loan-request'
import { PRIVILEGE_CODES, canAccessWithPrivileges } from '@/lib/access'
import { getCurrentMemberLiveDataset } from '@/lib/current-member-data'
import { resolveVoucherPeriod } from '@/lib/vouchers'
import { getMemberFinanceSummary } from '@/lib/member-finance'
import { saveLoanDecision, confirmLoanDisbursement } from '@/lib/review-decisions'

async function reviewLoan(formData: FormData) {
  'use server'

  const session = await getServerSession(authOptions)
  if (
    !session?.user?.id ||
    !(await canAccessWithPrivileges(
      { id: session.user.id, role: session.user.role },
      PRIVILEGE_CODES.REVIEW_LOANS
    ))
  ) {
    redirect('/dashboard')
  }

  const loanId = String(formData.get('loanId') || '')
  const action = String(formData.get('action') || '')

  if (!loanId || !['approve', 'reject', 'confirm'].includes(action)) {
    return
  }

  const loan = await prisma.loan.findUnique({
    where: { id: loanId },
    include: {
      user: {
        select: {
          balance: true,
          loanBalance: true,
          createdAt: true,
          staffId: true,
        },
      },
    },
  })

  if (!loan || loan.userId === session.user.id) redirect('/dashboard/loans?error=review')
  let saved = false
  try {
    if (action !== 'reject') {
      const finance = await getMemberFinanceSummary(loan.userId, loan.user.staffId)
      if (finance.loanOutstanding > 0) throw new Error('Existing outstanding loan.')
    }
    saved = action === 'confirm'
      ? await confirmLoanDisbursement(loan.id, session.user.id, String(formData.get('reference') || ''))
      : await saveLoanDecision(loan, action === 'approve', session.user.id)
  } catch {
    redirect('/dashboard/loans?error=review')
  }
  if (!saved) redirect('/dashboard/loans?error=review')

  revalidatePath('/dashboard', 'layout')
  revalidatePath('/dashboard/loans')
  revalidatePath('/dashboard/transactions')
  revalidatePath('/dashboard/my-loans')
  revalidatePath('/dashboard/history')
  revalidatePath('/dashboard/apply-loan')
  redirect('/dashboard/loans')
}

export default async function LoansPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams
  const session = await getServerSession(authOptions)

  if (!session?.user?.email || !session?.user?.id) {
    redirect('/login')
  }

  if (
    !(await canAccessWithPrivileges(
      { id: session.user.id, role: session.user.role },
      PRIVILEGE_CODES.REVIEW_LOANS
    ))
  ) {
    redirect('/dashboard')
  }

  const [pendingLoans, recentLoans, currentDataset, awaiting] = await Promise.all([
    prisma.loan.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      include: {
        user: {
          select: {
            name: true,
            email: true,
            phone: true,
            staffId: true,
            department: true,
            createdAt: true,
            balance: true,
            loanBalance: true,
            bankName: true,
            bankAccountNumber: true,
            bankAccountName: true,
          },
        },
      },
    }).then(moneyView),
    prisma.loan.findMany({
      where: { status: { in: ['APPROVED', 'REJECTED', 'COMPLETED'] } },
      orderBy: [{ approvedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      take: 10,
      include: {
        user: {
          select: {
            name: true,
            staffId: true,
            email: true,
          },
        },
      },
    }).then(moneyView),
    getCurrentMemberLiveDataset(resolveVoucherPeriod().period),
    prisma.loan.findMany({
      where: { status: 'AWAITING_DISBURSEMENT' }, orderBy: { approvedAt: 'asc' },
      select: { id: true, userId: true, amount: true, totalRepayable: true, duration: true,
        user: { select: { name: true, staffId: true } } },
    }).then(moneyView),
  ])
  const ledgerLoans = currentDataset.rows.filter((row) => row.loanAmount > 0)
  const ledgerLoanByStaffId = new Map(
    ledgerLoans.map((row) => [row.staffId.trim().toUpperCase(), row.loanAmount])
  )

  return (
    <div className="admin-page">
      <AdminHeading title="Loan requests" />
      {error && <p role="alert" className="card p-4">Nothing was posted. Check eligibility, request status and the unique bank reference. A different administrator must review their own loan.</p>}
      {awaiting.length > 0 && (
        <section className="card space-y-4 p-6">
          <h2 className="text-lg font-semibold">Awaiting transfer</h2>
          <p>Confirm only after the bank has paid the member. This records the loan and starts repayment tracking. It does not send money.</p>
          {awaiting.map(loan => (
            <form action={reviewLoan} key={loan.id} className="flex flex-wrap items-end gap-4 border-t pt-4">
              <div className="mr-auto">
                <p className="font-semibold">{loan.user.name} ({loan.user.staffId})</p>
                <p>Paid to member: {formatCurrency(loan.amount)}. Repayable: {formatCurrency(loan.totalRepayable ?? 0)} over {loan.duration} months.</p>
              </div>
              <input type="hidden" name="loanId" value={loan.id} />
              <input type="hidden" name="action" value="confirm" />
              <label>Bank transfer reference
                <input name="reference" className="mt-1 block rounded-lg border bg-surface p-2" required minLength={4} maxLength={100} />
              </label>
              <AdminSubmit pendingLabel="Recording..." disabled={loan.userId === session.user.id} className="btn-ghost">Confirm transfer</AdminSubmit>
            </form>
          ))}
        </section>
      )}
      <ReviewQueue empty="No loan requests to review." groups={[
        { value: 'pending', title: 'Awaiting review', count: pendingLoans.length, content: <AdminCollection>
              {pendingLoans.map((loan) => {
                const application = sanitizeLoanApplicationData(loan.applicationData)
                const maxEligible = getLoanLimit(loan.user?.balance || 0)
                const own = loan.userId === session.user.id
                const eligibleTenure = hasLoanTenureElapsed(loan.user.createdAt)
                const hasOutstandingLoan =
                  (loan.user?.loanBalance || 0) > 0 ||
                  (ledgerLoanByStaffId.get((loan.user?.staffId || '').trim().toUpperCase()) || 0) >
                    0
                const canApprove =
                  !hasOutstandingLoan &&
                  loan.amount <= maxEligible &&
                  eligibleTenure

                return (
                  <AdminReviewItem
                    key={loan.id}
                    heading={loan.user?.name || 'Unnamed member'}
                    meta={loan.purpose}
                    status={loan.status}
                    amount={formatCurrency(loan.amount)}
                    searchText={
                      (loan.user?.name || '') +
                      ' ' +
                      loan.purpose +
                      ' ' +
                      (loan.user?.staffId || '')
                    }
                  >
                    <DetailRows rows={[
                      { label: 'Staff ID', value: loan.user.staffId },
                      { label: 'Requested amount', value: formatCurrency(loan.amount) },
                      { label: 'Loan limit', value: formatCurrency(maxEligible) },
                      { label: 'Thrift savings', value: formatCurrency(loan.user.balance) },
                      { label: 'Repayment term', value: loan.duration + (loan.duration === 1 ? ' month' : ' months') },
                      { label: 'Admin fee', value: (loan.interestRate ?? LOAN_REQUEST_POLICY.adminChargePercent) + '%' },
                      { label: 'Loan type', value: application?.loan.type || 'General' },
                      { label: 'Submitted', value: formatDateTime(loan.createdAt) },
                      { label: 'Member since', value: formatDate(loan.user.createdAt) },
                      { label: 'Phone', value: loan.user.phone || application?.applicant.phone || null },
                      ...(loan.user.email && !loan.user.email.endsWith('@internal.ummahcoop')
                        ? [{ label: 'Email', value: loan.user.email }] : []),
                      ...(loan.user.department ? [{ label: 'Department', value: loan.user.department }] : []),
                      ...(application && application.applicant.thriftSavings !== loan.user.balance
                        ? [{ label: 'Thrift at application', value: formatCurrency(application.applicant.thriftSavings) }] : []),
                      ...(application ? [
                        { label: 'Special savings at application', value: formatCurrency(application.applicant.specialSavings) },
                        { label: 'Monthly contribution', value: formatCurrency(application.applicant.monthlyContribution) },
                      ] : []),
                      ...(application?.applicant.phone && loan.user.phone && application.applicant.phone !== loan.user.phone
                        ? [{ label: 'Phone on application', value: application.applicant.phone }] : []),
                    ]} />
                    {loan.notes && <p>{loan.notes}</p>}
                    <section>
                      <h3>Guarantors</h3>
                      {application?.guarantors.length ? (
                        <DetailRows rows={application.guarantors.map(person => ({
                          id: person.staffId,
                          label: person.name + ' (' + person.staffId + ')',
                          value: <>{person.phone || 'No phone'}{person.department && <><br />{person.department}</>}</>,
                        }))} />
                      ) : <p>No guarantors recorded.</p>}
                    </section>
                    {(loan.user.bankName || loan.user.bankAccountNumber || loan.user.bankAccountName) && (
                      <DetailRows rows={[
                        { label: 'Bank', value: loan.user.bankName },
                        { label: 'Account number', value: loan.user.bankAccountNumber },
                        { label: 'Account name', value: loan.user.bankAccountName },
                      ]} />
                    )}
                    {own ? <p>Another admin must review your loan.</p> : (
                      <>
                        {hasOutstandingLoan && <p>The member has an outstanding loan.</p>}
                        {!eligibleTenure && <p>Membership must be at least {LOAN_REQUEST_POLICY.minTenureMonths} months.</p>}
                        {loan.amount > maxEligible && <p>The amount exceeds the member’s loan limit.</p>}
                        {canApprove && <p>Repayments start after you confirm the bank transfer.</p>}
                        <form action={reviewLoan} className="review-actions">
                          <input type="hidden" name="loanId" value={loan.id} />
                          <AdminSubmit name="action" value="approve" disabled={!canApprove}>Approve loan</AdminSubmit>
                          <AdminSubmit name="action" value="reject" className="btn-ghost">Decline</AdminSubmit>
                        </form>
                      </>
                    )}
                  </AdminReviewItem>
                )
              })}
            </AdminCollection> },
        { value: 'deductions', title: 'Monthly deductions', count: ledgerLoans.length, content: <AdminCollection>
          {ledgerLoans.map(row => (
            <AdminReviewItem key={row.staffId} heading={row.name} searchText={row.staffId + ' ' + row.name}
              meta={row.staffId} amount={formatCurrency(row.loanAmount)}>
              <dl className="admin-facts">
                <div><dt>{currentDataset.posted ? 'Posted repayment' : 'Scheduled repayment'}</dt><dd>{formatCurrency(row.loanAmount)}</dd></div>
                <div><dt>Deduction month</dt><dd>{currentDataset.period}</dd></div>
              </dl>
            </AdminReviewItem>
          ))}
        </AdminCollection> },
        { value: 'reviewed', title: 'Recent decisions', count: recentLoans.length, content: <AdminCollection>
          {recentLoans.map(loan => (
            <AdminReviewItem key={loan.id} heading={loan.user.name || 'Unnamed member'}
              searchText={[loan.user.name, loan.user.staffId, loan.status].join(' ')}
              meta={'Staff ID ' + (loan.user.staffId || 'Not set')} status={loan.status} amount={formatCurrency(loan.amount)}>
              <dl className="admin-facts">
                <div><dt>Loan amount</dt><dd>{formatCurrency(loan.amount)}</dd></div>
                <div><dt>Duration</dt><dd>{loan.duration} months</dd></div>
                {loan.approvedAt && <div><dt>Decision date</dt><dd>{formatDateTime(loan.approvedAt)}</dd></div>}
              </dl>
            </AdminReviewItem>
          ))}
        </AdminCollection> },
      ]} />
    </div>
  )
}
