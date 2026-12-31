import { moneyView } from '@/lib/money'
import Link from 'next/link'
import { getServerSession } from 'next-auth/next'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { canAccessWithPrivileges, PRIVILEGE_CODES } from '@/lib/access'
import { resolveContributionPlans } from '@/lib/contribution-plans'
import { savingsPeriod, shiftSavingsPeriod } from '@/lib/savings-change-policy'
import { formatCurrency, formatDateTime } from '@/lib/utils'
import { AdminHeading, AdminStats } from '@/components/admin/admin-ui'
import { AdminCollection, AdminReviewItem, ReviewQueue } from '@/components/admin/admin-collection'
import { SavingsActionForm } from './ActionForm'
import { SavingsComparison } from './SavingsComparison'
import { submitSavingsChange, cancelSavingsChangeAction, reviewSavingsChangeAction } from './actions'

function monthLabel(period: string) {
  return new Date(`${period}-01T12:00:00Z`).toLocaleDateString('en-NG', { timeZone: 'Africa/Lagos', month: 'long', year: 'numeric' })
}

export default async function SavingsChangesPage({ searchParams }: { searchParams?: Promise<{ view?: string }> }) {
  const params = await searchParams
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) redirect('/login')
  const member = await prisma.user.findUnique({ where: { id: session.user.id }, select: {
    id: true, role: true, status: true, createdAt: true, monthlyContribution: true, specialContribution: true,
  } }).then(moneyView)
  if (!member || member.status !== 'ACTIVE') redirect('/dashboard')
  const reviewing = (member.role !== 'MEMBER' || params?.view !== 'member') &&
    await canAccessWithPrivileges(member, PRIVILEGE_CODES.EDIT_MEMBERS)
  if (!reviewing && member.role !== 'MEMBER') redirect('/dashboard')
  const period = savingsPeriod(), minimum = shiftSavingsPeriod(period), maximum = shiftSavingsPeriod(period, 12)
  const requests = await prisma.savingsChangeRequest.findMany({
    where: reviewing ? {} : { userId: member.id },
    orderBy: [{ createdAt: 'desc' }],
    // Keep all pending requests visible; paginate the rendered lists below.
    include: { user: { select: { name: true, staffId: true, status: true } }, reviewedBy: { select: { name: true } } },
  }).then(moneyView)
  const [current] = await resolveContributionPlans([member], period)
  const pending = requests.filter(request => request.status === 'PENDING')
  const scheduled = requests.filter(request => request.status === 'APPROVED' && request.effectivePeriod! > period)
  const blocked = !reviewing && (pending.length > 0 || scheduled.length > 0)

  return (
    <div className={reviewing ? 'admin-page' : 'admin-page member-page'}>
      <AdminHeading title={reviewing ? 'Savings change requests' : 'Change savings'}
        description={reviewing ? undefined : monthLabel(period)}
        actions={member.role === 'MEMBER' && reviewing
          ? <Link className="btn-secondary" href="/dashboard/savings-changes?view=member">My own savings</Link>
          : undefined} />
      {!reviewing && <>
        <AdminStats items={[
          { label: 'Current monthly thrift', value: formatCurrency(current.monthlyContribution || 0) },
          { label: 'Current monthly special', value: formatCurrency(current.specialContribution || 0) },
        ]} />
        {blocked ? <p role="status">{pending.length
          ? 'Your request is awaiting approval. You can cancel it before requesting a different amount.'
          : 'Your approved change starts in ' + monthLabel(scheduled[0].effectivePeriod!) + '.'}</p> :
          <section className="member-section">
            <h2>New monthly amounts</h2>
            <SavingsActionForm action={submitSavingsChange} label="Request savings change" memberPlan>
              <p className="admin-form-note">Choose at least one plan. Enter ₦10,000 or more per plan, or 0 for an unused plan.</p>
              <div className="member-fields">
                <label>New monthly thrift
                  <input className="settings-input" name="thrift" type="number" required min="0" max="100000000" step="1"
                    defaultValue={current.monthlyContribution || 0} />
                </label>
                <label>New monthly special
                  <input className="settings-input" name="special" type="number" required min="0" max="100000000" step="1"
                    defaultValue={current.specialContribution || 0} />
                </label>
                <label>Requested start month
                  <input className="settings-input" type="month" name="requestedPeriod" required
                    min={minimum} max={maximum} defaultValue={minimum} />
                </label>
                <label>Reason (optional)
                  <textarea name="reason" className="settings-input" rows={2} maxLength={1000} />
                </label>
              </div>
              <p className="admin-form-note">Changes apply to future deductions after admin approval.</p>
            </SavingsActionForm>
          </section>}
      </>}
      {(reviewing || requests.length > 0) && <ReviewQueue empty="No savings changes requested." groups={[
        { value: 'pending', title: reviewing ? 'Awaiting review' : 'Pending requests', rows: pending },
        { value: 'history', title: 'Request history', rows: requests.filter(request => request.status !== 'PENDING') },
      ].map(group => ({
        title: group.title, value: group.value, count: group.rows.length,
        content: <AdminCollection searchable={reviewing}>
          {group.rows.map(request => <AdminReviewItem key={request.id}
            heading={reviewing ? request.user.name || 'Unnamed member' : `Requested ${monthLabel(request.requestedPeriod)}`}
            meta={reviewing ? `Staff ID ${request.user.staffId || 'Not set'}` : formatDateTime(request.createdAt)}
            status={request.status} searchText={`${request.user.name} ${request.user.staffId} ${request.status}`}>
            <SavingsComparison previousThrift={request.previousThrift} previousSpecial={request.previousSpecial}
              requestedThrift={request.requestedThrift} requestedSpecial={request.requestedSpecial} />
            <dl className="grid gap-5 sm:grid-cols-2">
              <div><dt className="text-sm text-muted-foreground">Requested month</dt><dd>{monthLabel(request.requestedPeriod)}</dd></div>
              {request.effectivePeriod && <div><dt className="text-sm text-muted-foreground">Approved start month</dt><dd>{monthLabel(request.effectivePeriod)}{request.effectivePeriod <= period ? ' (in effect)' : ' (scheduled)'}</dd></div>}
            </dl>
            {request.reason && <p className="mt-4">Member note: {request.reason}</p>}
            {request.reviewNote && <p className="mt-4">Admin note: {request.reviewNote}</p>}
            {request.reviewedAt && <p className="mt-4 text-sm text-muted-foreground">Reviewed by {request.reviewedBy?.name || 'Admin'} on {formatDateTime(request.reviewedAt)}</p>}
            {request.status === 'PENDING' && <div className="mt-6">
              {reviewing ? request.userId === member.id ? <p>Another authorised admin must review your own request.</p> :
                <SavingsActionForm action={reviewSavingsChangeAction} label="Approve and schedule" review>
                  <input type="hidden" name="requestId" value={request.id} />
                  <label className="block space-y-2"><span className="block">Effective month</span><input className="settings-input" type="month" name="effectivePeriod" required min={request.requestedPeriod > minimum ? request.requestedPeriod : minimum} max={maximum} defaultValue={request.requestedPeriod > minimum ? request.requestedPeriod : minimum} /></label>
                  <label className="block space-y-2"><span className="block">Review note (optional)</span><textarea className="settings-input" name="note" rows={2} maxLength={1000} /></label>
                </SavingsActionForm> : <SavingsActionForm action={cancelSavingsChangeAction} label="Cancel this request"><input type="hidden" name="requestId" value={request.id} /></SavingsActionForm>}
            </div>}
          </AdminReviewItem>)}
        </AdminCollection>
      }))} />}
    </div>
  )
}
