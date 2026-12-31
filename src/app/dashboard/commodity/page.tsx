import { repayCommodity } from '@/lib/repayments'
import { loanTerms, moneyView } from '@/lib/money'
import { AdminHeading } from '@/components/admin/admin-ui'
import { AdminCollection, AdminReviewItem, AdminSubmit, ReviewQueue } from '@/components/admin/admin-collection'
import { getServerSession } from 'next-auth/next'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { formatCurrency, formatDateTime } from '@/lib/utils'
import { canAccessWithPrivileges, PRIVILEGE_CODES } from '@/lib/access'
import { getMemberFinanceSummary } from '@/lib/member-finance'
import CommodityClient from './CommodityClient'
import { DetailRows } from '@/components/member/account-ui'
import { commodityAmounts, commodityName } from '@/lib/commodity-display'

async function submitCommodityRequest(formData: FormData) {
  'use server'

  const session = await getServerSession(authOptions)
  if (!session?.user?.id || session.user.role !== 'MEMBER') {
    redirect('/dashboard')
  }

  const itemName = String(formData.get('itemName') || '').trim()
  const preferredPrice = Number(formData.get('preferredPrice') || 0)
  const notes = String(formData.get('notes') || '').trim()

  if (!itemName || itemName.length > 160)
    return { error: 'Enter an item name of up to 160 characters.' }
  if (!Number.isFinite(preferredPrice) || preferredPrice < 0)
    return { error: 'Enter a valid budget.' }
  if (notes.length > 2000) return { error: 'Keep your notes under 2,000 characters.' }

  await prisma.commodityRequest.create({
    data: {
      userId: session.user.id,
      itemCategory: itemName,
      itemModel: notes || 'Open Request',
      preferredBudget: Number.isFinite(preferredPrice) && preferredPrice >= 0 ? preferredPrice : 0,
      preferredMonths: 0,
      contactPreference: 'BOTH',
      notes,
      status: 'PENDING',
    },
  })

  revalidatePath('/dashboard', 'layout')
  return { success: true }
}

async function cancelCommodityRequest(formData: FormData) {
  'use server'
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) redirect('/dashboard')

  const requestId = String(formData.get('requestId') || '')
  if (!requestId) return { error: 'Request not found.' }

  const result = await prisma.commodityRequest.updateMany({
    where: { id: requestId, userId: session.user.id, status: 'PENDING' },
    data: { status: 'CANCELLED' },
  })
  if (!result.count) return { error: 'This request has already been reviewed or cancelled.' }
  revalidatePath('/dashboard', 'layout')
  return { success: true }
}

async function reviewCommodityRequest(formData: FormData) {
  'use server'

  const session = await getServerSession(authOptions)
  if (
    !session?.user?.id ||
    !(await canAccessWithPrivileges(
      { id: session.user.id, role: session.user.role },
      PRIVILEGE_CODES.REVIEW_COMMODITY
    ))
  ) {
    redirect('/dashboard')
  }

  const requestId = String(formData.get('requestId') || '')
  const action = String(formData.get('action') || '')
  const adminFeedback = String(formData.get('adminFeedback') || '').trim()
  const adminQuotedPrice = Number(formData.get('adminQuotedPrice') || 0)
  const adminApprovedMonths = Number(formData.get('adminApprovedMonths') || 0)

  const status = String(formData.get('status') || '')
  if (!requestId || !['offer', 'approve', 'reject'].includes(action) ||
      (status !== 'PENDING' && status !== 'OFFERED')) {
    redirect('/dashboard/commodity?review=true&error=review')
  }

  const review = {
    reviewedBy: session.user.name || session.user.email || 'Admin',
    reviewedAt: new Date(),
  }
  const where = { id: requestId, userId: { not: session.user.id }, status } as const
  if (action === 'reject') {
    const result = await prisma.commodityRequest.updateMany({
      where,
      data: { ...review, status: 'REJECTED', adminFeedback: adminFeedback || 'Request declined after review.' },
    })
    if (!result.count) redirect('/dashboard/commodity?review=true&error=review')
  } else {
    if (!Number.isFinite(adminQuotedPrice) || adminQuotedPrice <= 0 ||
        !/^\d{1,12}(\.\d{1,2})?$/.test(String(adminQuotedPrice)) ||
        !Number.isInteger(adminApprovedMonths) || adminApprovedMonths < 3 || adminApprovedMonths > 24) {
      redirect('/dashboard/commodity?review=true&error=terms')
    }
    const result = await prisma.commodityRequest.updateMany({
      where,
      data: {
        ...review,
        status: action === 'offer' ? 'OFFERED' : 'APPROVED',
        adminQuotedPrice,
        adminApprovedMonths,
        adminMonthlyRepayment: loanTerms(adminQuotedPrice, 0, adminApprovedMonths).monthlyPayment,
        adminFeedback: adminFeedback || (action === 'offer' ? 'Offer prepared.' : 'Commodity request approved.'),
      },
    })
    if (!result.count) redirect('/dashboard/commodity?review=true&error=review')
  }

  revalidatePath('/dashboard', 'layout')
}

async function recordCommodityRepayment(formData: FormData) {
  'use server'

  const session = await getServerSession(authOptions)
  if (
    !session?.user?.id ||
    !(await canAccessWithPrivileges(
      { id: session.user.id, role: session.user.role },
      PRIVILEGE_CODES.REVIEW_COMMODITY
    ))
  ) {
    redirect('/dashboard')
  }

  const requestId = String(formData.get('requestId') || '').trim()
  const amount = Number(formData.get('amount') || 0)
  const notes = String(formData.get('notes') || '').trim()

  if (!requestId || !Number.isFinite(amount) || amount <= 0) {
    redirect('/dashboard/commodity?review=true&error=repayment')
  }

  const request = await prisma.commodityRequest.findUnique({
    where: { id: requestId },
    select: { userId: true, status: true },
  })

  if (!request || request.status !== 'APPROVED' || request.userId === session.user.id) {
    redirect('/dashboard/commodity?review=true&error=repayment')
  }
  try {
    await prisma.$transaction(async tx => {
      const receipt = await repayCommodity(tx, { userId: request.userId, commodityRequestId: requestId,
        date: new Date(), amount, notes: notes || undefined })
      await tx.transaction.create({ data: { userId: request.userId, amount, type: 'COMMODITY_REPAYMENT',
        reference: 'commodity:' + receipt.id, description: 'Direct commodity repayment' } })
    })
  } catch {
    redirect('/dashboard/commodity?review=true&error=repayment')
  }

  revalidatePath('/dashboard', 'layout')
}

export default async function CommodityPage({ searchParams }: {
  searchParams: Promise<{ review?: string; view?: string; error?: string }>
}) {
  const params = await searchParams
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) redirect('/login')
  const actor = { id: session.user.id, role: session.user.role }
  const review = actor.role !== 'MEMBER' || (params.review === 'true' && params.view !== 'member')
  if (review && await canAccessWithPrivileges(actor, PRIVILEGE_CODES.REVIEW_COMMODITY)) {
    const requests = await prisma.commodityRequest.findMany({
      where: { status: { in: ['PENDING', 'OFFERED', 'APPROVED', 'REJECTED'] } },
      orderBy: [{ reviewedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'asc' }],
      include: {
        user: { select: { name: true, staffId: true, phone: true, email: true, department: true } },
        repayments: { select: { amount: true } },
      },
    }).then(moneyView)
    const queues = [
      { value: 'pending', title: 'Awaiting review', status: 'PENDING' },
      { value: 'offers', title: 'Offers', status: 'OFFERED' },
      { value: 'approved', title: 'Approved', status: 'APPROVED' },
      { value: 'rejected', title: 'Declined', status: 'REJECTED' },
    ]
    return (
      <div className="admin-page">
        <AdminHeading title="Commodity requests" />
        {params.error && <p role="alert" className="ledger-warning">
          {params.error === 'repayment' ? 'Repayment not recorded. Check the amount and remaining balance.'
            : params.error === 'terms' ? 'Enter a price and a repayment term of 3 to 24 months.'
            : 'This request is no longer available for your review.'}
        </p>}
        <ReviewQueue key={params.error} empty="No commodity requests." groups={queues.map(group => {
          const rows = requests.filter(item => item.status === group.status)
          return {
            value: group.value, title: group.title, count: rows.length,
            content: <AdminCollection>
              {rows.map(item => {
                const { user, adminQuotedPrice: price } = item
                const own = item.userId === actor.id
                const deciding = item.status === 'PENDING' || item.status === 'OFFERED'
                const approved = item.status === 'APPROVED'
                const { paid, outstanding } = commodityAmounts(price, item.repayments)
                const name = commodityName(item)
                const amount = price ?? item.preferredBudget
                return (
                  <AdminReviewItem key={item.id} heading={user.name || 'Unnamed member'} meta={name}
                    searchText={[user.name, user.staffId, user.email, name, item.itemCategory].join(' ')}
                    amount={amount ? formatCurrency(amount) : deciding ? 'Awaiting quote' : undefined}
                    status={approved && outstanding === 0 ? 'REPAID' : undefined}>
                    <DetailRows rows={[
                      { label: 'Staff ID', value: user.staffId },
                      { label: 'Requested', value: formatDateTime(item.createdAt) },
                      ...(user.phone ? [{ label: 'Phone', value: user.phone }] : []),
                      ...(user.email && !user.email.endsWith('@internal.ummahcoop')
                        ? [{ label: 'Email', value: user.email }] : []),
                      ...(user.department ? [{ label: 'Department', value: user.department }] : []),
                      ...(item.preferredBudget > 0 ? [{ label: 'Requested budget', value: formatCurrency(item.preferredBudget) }] : []),
                      ...(price !== null ? [{ label: approved ? 'Purchase cost' : 'Quoted cost', value: formatCurrency(price) }] : []),
                      ...(item.adminApprovedMonths ? [{ label: 'Repayment term', value: item.adminApprovedMonths + ' months' }] : []),
                      ...(item.adminMonthlyRepayment ? [{ label: 'Monthly repayment', value: formatCurrency(item.adminMonthlyRepayment) }] : []),
                      ...(approved ? [
                        { label: 'Repaid', value: formatCurrency(paid) },
                        { label: 'Outstanding', value: outstanding === null ? 'Not recorded' : formatCurrency(outstanding) },
                      ] : []),
                      ...(item.reviewedAt ? [{ label: 'Reviewed', value: formatDateTime(item.reviewedAt) }] : []),
                    ]} />
                    {item.notes && <p>{item.notes}</p>}
                    {item.adminFeedback && <p>{item.adminFeedback}</p>}
                    {own && (deciding || approved) && <p>Another admin must handle your request.</p>}
                    {!own && deciding && (
                      <form action={reviewCommodityRequest} className="account-form">
                        <input type="hidden" name="requestId" value={item.id} />
                        <input type="hidden" name="status" value={item.status} />
                        <label>Quoted price (₦)
                          <input name="adminQuotedPrice" type="number" min="0.01" step="0.01" max="999999999999.99"
                            className="settings-input" defaultValue={price ?? (item.preferredBudget || '')} required />
                        </label>
                        <label>Repayment term in months
                          <input name="adminApprovedMonths" type="number" min={3} max={24} step={1}
                            className="settings-input" defaultValue={item.adminApprovedMonths ?? 6} required />
                        </label>
                        <label>Note to member (optional)
                          <textarea className="settings-input" rows={2} name="adminFeedback" />
                        </label>
                        <div className="review-actions">
                          <AdminSubmit name="action" value="offer" className="btn-ghost">
                            {item.status === 'OFFERED' ? 'Update offer' : 'Send offer'}
                          </AdminSubmit>
                          <AdminSubmit name="action" value="approve">Approve request</AdminSubmit>
                          <AdminSubmit name="action" value="reject" formNoValidate className="btn-ghost">Decline</AdminSubmit>
                        </div>
                      </form>
                    )}
                    {!own && approved && outstanding !== null && outstanding > 0 && (
                      <form action={recordCommodityRepayment} className="account-form">
                        <input type="hidden" name="requestId" value={item.id} />
                        <label>Repayment amount (₦)
                          <input type="number" name="amount" min="0.01" max={outstanding} step="0.01"
                            required className="settings-input" />
                        </label>
                        <label>Notes (optional)<input name="notes" className="settings-input" /></label>
                        <AdminSubmit>Record repayment</AdminSubmit>
                      </form>
                    )}
                  </AdminReviewItem>
                )
              })}
            </AdminCollection>,
          }
        })} />
      </div>
    )
  }
  if (actor.role !== 'MEMBER') redirect('/dashboard')

  const member = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { staffId: true },
  })
  if (!member) redirect('/login')
  const requests = await prisma.commodityRequest.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      itemCategory: true,
      itemModel: true,
      preferredBudget: true,
      notes: true,
      status: true,
      createdAt: true,
      adminQuotedPrice: true,
      adminApprovedMonths: true,
      adminMonthlyRepayment: true,
      adminFeedback: true,
      repayments: { orderBy: { date: 'desc' }, select: { id: true, amount: true, date: true } },
    },
  }).then(moneyView)
  const finance = await getMemberFinanceSummary(session.user.id, member.staffId)
  return (
    <CommodityClient
      requests={requests.map((request) => ({
        ...request,
        createdAt: request.createdAt.toISOString(),
        repayments: request.repayments.map((payment) => ({
          ...payment,
          date: payment.date.toISOString(),
        })),
      }))}
      totals={{
        collected: finance.commodityCollected,
        paid: finance.commodityPaid,
        outstanding: finance.commodityOutstanding,
        period: finance.ledgerPeriod,
      }}
      submitAction={submitCommodityRequest}
      cancelAction={cancelCommodityRequest}
    />
  )
}
