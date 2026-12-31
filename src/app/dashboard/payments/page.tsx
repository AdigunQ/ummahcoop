import { moneyView } from '@/lib/money'
import { DetailRows } from '@/components/member/account-ui'
import { AdminHeading } from '@/components/admin/admin-ui'
import { AdminCollection, AdminReviewItem, AdminSubmit, ReviewQueue } from '@/components/admin/admin-collection'
import { getServerSession } from 'next-auth/next'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { savePaymentDecision } from '@/lib/review-decisions'
import { formatCurrency, formatDateTime } from '@/lib/utils'
import { canAccessWithPrivileges, PRIVILEGE_CODES } from '@/lib/access'

async function reviewPayment(formData: FormData) {
  'use server'

  const session = await getServerSession(authOptions)
  if (
    !session?.user?.id ||
    !(await canAccessWithPrivileges(
      { id: session.user.id, role: session.user.role },
      PRIVILEGE_CODES.REVIEW_PAYMENTS
    ))
  ) {
    redirect('/dashboard')
  }

  const paymentId = String(formData.get('paymentId') || '')
  const action = String(formData.get('action') || '')

  if (!paymentId || !['approve', 'reject'].includes(action)) {
    return
  }

  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { user: true },
  })

  if (!payment || payment.status !== 'PENDING') {
    redirect('/dashboard/payments')
  }

  const approved = action === 'approve'

  try {
    if (!await savePaymentDecision(payment, approved, session.user.id)) throw new Error('Payment not available.')
  } catch {
    redirect('/dashboard/payments?error=review')
  }

  revalidatePath('/dashboard', 'layout')
  revalidatePath('/dashboard/payments')
  revalidatePath('/dashboard/transactions')
  revalidatePath('/dashboard/my-loans')
  revalidatePath('/dashboard/history')
  redirect('/dashboard/payments')
}

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await getServerSession(authOptions)

  if (!session?.user?.email) {
    redirect('/login')
  }

  if (
    !session.user.id ||
    !(await canAccessWithPrivileges(
      { id: session.user.id, role: session.user.role },
      PRIVILEGE_CODES.REVIEW_PAYMENTS
    ))
  ) {
    redirect('/dashboard')
  }

  const [pendingPayments, reviewedPayments] = await Promise.all([
    prisma.payment.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      include: {
        user: {
          select: {
            name: true,
            email: true,
            staffId: true,
            department: true,
          },
        },
      },
    }).then(moneyView),
    prisma.payment.findMany({
      where: { status: { in: ['APPROVED', 'REJECTED'] } },
      orderBy: [{ reviewedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      take: 8,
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
  ])

  return (
    <div className="admin-page">
      <AdminHeading title="Payments" />
      {(await searchParams).error && <p role="alert" className="card p-4">Payment not posted. Check the date, outstanding loan or previously collected registration fee. A payment cannot be approved twice.</p>}
      <ReviewQueue empty="No payments to review." groups={[
        { value: 'pending', title: 'Awaiting review', count: pendingPayments.length, content: <AdminCollection>
              {pendingPayments.map((payment) => (
                <AdminReviewItem
                  key={payment.id}
                  heading={payment.user?.name || 'Unnamed member'}
                  meta={payment.type.replaceAll('_', ' ').toLowerCase()}
                  status={payment.status}
                  amount={formatCurrency(payment.amount)}
                  searchText={
                    (payment.user?.name || '') +
                    ' ' +
                    payment.type.replaceAll('_', ' ') +
                    ' ' +
                    (payment.user?.email || '') +
                    ' ' +
                    (payment.user?.staffId || '')
                  }
                >
                  <DetailRows rows={[
                    { label: 'Staff ID', value: payment.user.staffId },
                    { label: 'Amount', value: formatCurrency(payment.amount) },
                    { label: 'Payment date', value: formatDateTime(payment.date) },
                    { label: 'Submitted', value: formatDateTime(payment.createdAt) },
                    { label: 'Reference', value: payment.transactionReference },
                    ...(payment.user.email && !payment.user.email.endsWith('@internal.ummahcoop')
                      ? [{ label: 'Email', value: payment.user.email }] : []),
                    ...(payment.user.department ? [{ label: 'Department', value: payment.user.department }] : []),
                    { label: 'Proof of payment', value: payment.proofImage
                      ? <a className="admin-inline-link" href={payment.proofImage} target="_blank" rel="noreferrer">View proof</a>
                      : 'Not provided' },
                  ]} />
                  {payment.notes && <p>{payment.notes}</p>}
                  {payment.userId === session.user.id ? <p>Another admin must review your payment.</p> : (
                    <form action={reviewPayment} className="review-actions">
                      <input type="hidden" name="paymentId" value={payment.id} />
                      <AdminSubmit name="action" value="approve">Approve payment</AdminSubmit>
                      <AdminSubmit name="action" value="reject" className="btn-ghost">Decline</AdminSubmit>
                    </form>
                  )}
                </AdminReviewItem>
              ))}
            </AdminCollection> },
        { value: 'reviewed', title: 'Recent decisions', count: reviewedPayments.length, content: <AdminCollection>
          {reviewedPayments.map(payment => (
            <AdminReviewItem key={payment.id} heading={payment.user.name || 'Unnamed member'}
              searchText={[payment.user.name, payment.user.staffId, payment.status, payment.type].join(' ')}
              meta={'Staff ID ' + (payment.user.staffId || 'Not set')} status={payment.status} amount={formatCurrency(payment.amount)}>
              <dl className="admin-facts">
                <div><dt>Payment type</dt><dd>{payment.type.replaceAll('_', ' ').toLowerCase()}</dd></div>
                <div><dt>Amount</dt><dd>{formatCurrency(payment.amount)}</dd></div>
                <div><dt>Reviewed by</dt><dd>{payment.reviewedBy || 'Not recorded'}</dd></div>
                {payment.reviewedAt && <div><dt>Review date</dt><dd>{formatDateTime(payment.reviewedAt)}</dd></div>}
              </dl>
            </AdminReviewItem>
          ))}
        </AdminCollection> },
      ]} />
    </div>
  )
}
