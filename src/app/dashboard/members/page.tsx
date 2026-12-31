import { moneyView } from '@/lib/money'
import { AdminSubmit } from '@/components/admin/admin-collection'
import { AdminHeading } from '@/components/admin/admin-ui'
import { AdminCollection, AdminReviewItem } from '@/components/admin/admin-collection'
import { getServerSession } from 'next-auth/next'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { Check, X } from 'lucide-react'
import { formatCurrency, formatDate } from '@/lib/utils'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { canAccessWithPrivileges, PRIVILEGE_CODES } from '@/lib/access'

async function updateMemberStatus(formData: FormData) {
  'use server'

  const session = await getServerSession(authOptions)
  if (
    !session?.user?.id ||
    !(await canAccessWithPrivileges(
      { id: session.user.id, role: session.user.role },
      PRIVILEGE_CODES.APPROVE_MEMBERS
    ))
  ) {
    redirect('/dashboard')
  }

  const userId = String(formData.get('userId') || '')
  const action = String(formData.get('action') || '')

  if (!userId || !['approve', 'reject'].includes(action)) {
    return
  }

  await prisma.user.update({
    where: { id: userId },
    data: {
      status: action === 'approve' ? 'ACTIVE' : 'REJECTED',
    },
  })

  revalidatePath('/dashboard')
  revalidatePath('/dashboard', 'layout')
  revalidatePath('/dashboard/members')
  revalidatePath('/dashboard/member-data')
  revalidatePath('/dashboard/analytics')
  revalidatePath('/dashboard/directory')
  revalidatePath('/dashboard/vouchers')
  revalidatePath('/dashboard/finance-report')
}

export default async function MembersPage() {
  const session = await getServerSession(authOptions)

  if (!session?.user?.email) {
    redirect('/login')
  }

  if (
    !session.user.id ||
    !(await canAccessWithPrivileges(
      { id: session.user.id, role: session.user.role },
      PRIVILEGE_CODES.APPROVE_MEMBERS
    ))
  ) {
    redirect('/dashboard')
  }

  const pendingMembers = await prisma.user.findMany({
    where: {
      role: 'MEMBER',
      status: 'PENDING',
    },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      name: true,
      staffId: true,
      email: true,
      phone: true,
      department: true,
      savingsPlan: true,
      bankName: true,
      bankAccountNumber: true,
      bankAccountName: true,
      monthlyContribution: true,
      specialContribution: true,
      createdAt: true,
    },
  }).then(moneyView)

  return (
    <div className="admin-page">
      <AdminHeading title="Membership approvals" />
      {!pendingMembers.length ? (
        <p className="admin-empty">No membership applications awaiting approval.</p>
      ) : (
        <div className="admin-queue">
          <AdminCollection>
            {pendingMembers.map((member) => (
              <AdminReviewItem
                key={member.id}
                heading={member.name || 'Unnamed member'}
                meta={'Staff ID ' + (member.staffId || 'Not set')}
                status={'PENDING'}
                amount={formatCurrency(
                  (member.monthlyContribution || 0) + (member.specialContribution || 0)
                )}
                searchText={
                  (member.name || '') +
                  ' ' +
                  ('Staff ID ' + (member.staffId || 'Not set')) +
                  ' ' +
                  (member.staffId || '')
                }
              >
                <dl className="space-y-3">
                  <div className="flex justify-between gap-2"><dt>Monthly thrift</dt><dd>{formatCurrency(member.monthlyContribution || 0)}</dd></div>
                  <div className="flex justify-between gap-2"><dt>Monthly special</dt><dd>{formatCurrency(member.specialContribution || 0)}</dd></div>
                  <div className="flex justify-between gap-2"><dt>Applied</dt><dd>{formatDate(member.createdAt)}</dd></div>
                </dl>
                <div>
                  <details>
                    <summary className="cursor-pointer text-xs font-medium text-accent">
                      Contact and bank details
                    </summary>
                    <dl className="mt-3 space-y-2 text-xs">
                      {[
                        ['Phone', member.phone],
                        ['Department', member.department],
                        ['Email', member.email],
                        ['Bank', member.bankName],
                        ['Account number', member.bankAccountNumber],
                        ['Account name', member.bankAccountName],
                      ].map(([label, value]) => (
                        <div key={label} className="flex justify-between gap-4">
                          <dt className="text-muted-foreground">{label}</dt>
                          <dd className="break-all text-right">{value || 'Not provided'}</dd>
                        </div>
                      ))}
                    </dl>
                  </details>
                </div>
                <div className="flex justify-end gap-2">
                  <form action={updateMemberStatus}>
                    <input type="hidden" name="userId" value={member.id} />
                    <input type="hidden" name="action" value="reject" />
                    <AdminSubmit pendingLabel="Processing..." className="btn-ghost !min-h-10 !py-2 !text-xs">
                      <X className="h-3.5 w-3.5" /> Reject
                    </AdminSubmit>
                  </form>
                  <form action={updateMemberStatus}>
                    <input type="hidden" name="userId" value={member.id} />
                    <input type="hidden" name="action" value="approve" />
                    <AdminSubmit pendingLabel="Processing..." className="btn-primary !min-h-10 !py-2 !text-xs">
                      <Check className="h-3.5 w-3.5" /> Approve membership
                    </AdminSubmit>
                  </form>
                </div>
              </AdminReviewItem>
            ))}
          </AdminCollection>
        </div>
      )}
    </div>
  )
}
