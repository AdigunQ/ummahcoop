import { moneyView } from '@/lib/money'
import Link from 'next/link'
import { AdminHeading } from '@/components/admin/admin-ui'
import { AdminDataTable } from '@/components/admin/admin-data-table'
import { ClosureForm } from './ClosureForm'
import { getServerSession } from 'next-auth/next'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { formatCurrency, formatDateTime } from '@/lib/utils'

function resolveBank(
  useProfileBank: boolean,
  formData: FormData,
  profile: {
    bankName: string | null
    bankAccountNumber: string | null
    bankAccountName: string | null
  }
) {
  if (useProfileBank) {
    if (!profile.bankName || !profile.bankAccountNumber || !profile.bankAccountName) return null
    return {
      bankName: profile.bankName,
      bankAccountNumber: profile.bankAccountNumber,
      bankAccountName: profile.bankAccountName,
    }
  }

  const bankName = String(formData.get('payoutBankName') || '').trim()
  const bankAccountNumber = String(formData.get('payoutAccountNumber') || '').trim()
  const bankAccountName = String(formData.get('payoutAccountName') || '').trim()
  if (!bankName || !bankAccountName || bankAccountNumber.length < 10) return null
  return { bankName, bankAccountNumber, bankAccountName }
}

async function requestAccountClosure(formData: FormData) {
  'use server'

  const session = await getServerSession(authOptions)
  if (!session?.user?.id || session.user.role !== 'MEMBER') {
    redirect('/dashboard')
  }

  const consent = String(formData.get('consent') || '')
  const reason = String(formData.get('reason') || '').trim()
  const useProfileBank = String(formData.get('useProfileBank') || 'yes') === 'yes'
  if (consent !== 'yes') return

  const member = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      status: true,
      balance: true,
      loanBalance: true,
      bankName: true,
      bankAccountNumber: true,
      bankAccountName: true,
      loans: {
        where: { status: 'APPROVED', balance: { gt: 0 } },
        select: { id: true },
      },
    },
  }).then(moneyView)
  if (!member) return
  if (member.loanBalance > 0 || member.loans.length > 0) return

  const existing = await prisma.withdrawal.findFirst({
    where: {
      userId: member.id,
      type: 'FULL_DISCONTINUATION',
      status: { in: ['PENDING', 'APPROVED'] },
    },
    select: { id: true },
  })
  if (existing) return

  const payout = resolveBank(useProfileBank, formData, member)
  if (!payout) return

  await prisma.withdrawal.create({
    data: {
      userId: member.id,
      type: 'FULL_DISCONTINUATION',
      requestedAmount: member.balance,
      reason:
        reason ||
        'Member requested full membership discontinuation. Member understands settlement can take up to 3 months after admin approval.',
      status: 'PENDING',
      useProfileBank,
      payoutBankName: payout.bankName,
      payoutAccountNumber: payout.bankAccountNumber,
      payoutAccountName: payout.bankAccountName,
    },
  })

  revalidatePath('/dashboard/delete-account')
  revalidatePath('/dashboard/withdrawals')
}

export default async function DeleteAccountPage() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id || !session.user.email) redirect('/login')
  if (session.user.role !== 'MEMBER') redirect('/dashboard')

  const member = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      bankName: true,
      bankAccountNumber: true,
      bankAccountName: true,
      balance: true,
      loanBalance: true,
      loans: { where: { status: 'APPROVED', balance: { gt: 0 } }, select: { id: true }, take: 1 },
      withdrawals: {
        where: { type: 'FULL_DISCONTINUATION' },
        orderBy: { requestedAt: 'desc' },
        select: { id: true, requestedAt: true, requestedAmount: true, status: true, reviewedAt: true, closureDate: true },
      },
    },
  }).then(moneyView)
  if (!member) redirect('/login')

  const outstandingLoan = member.loanBalance > 0 || member.loans.length > 0
  const current = member.withdrawals.find(row => ['PENDING', 'APPROVED'].includes(row.status))
  const account = member.bankName && member.bankAccountNumber && member.bankAccountName
    ? { bank: member.bankName, number: member.bankAccountNumber, name: member.bankAccountName }
    : null
  return (
    <div className="admin-page member-page">
      <AdminHeading title="Membership closure" actions={
        <Link href="/dashboard/withdrawals?view=member" className="btn-ghost">Back to withdrawals</Link>
      } />
      <section className="member-option">
        <h2>Thrift savings</h2>
        <strong>{formatCurrency(member.balance)}</strong>
        {current ? <p role="status">{current.status === 'PENDING'
          ? 'Your closure request is under review.' : 'Your closure request has been approved.'}</p>
          : outstandingLoan ? (
            <p>Repay your outstanding loan before closing your membership.{' '}
              <Link href="/dashboard/my-loans?view=member" className="admin-inline-link">View my loans</Link>
            </p>
          ) : <p>After approval, your savings will be paid to the bank account you choose.</p>}
      </section>
      {!current && !outstandingLoan && <ClosureForm account={account} action={requestAccountClosure} />}
      {member.withdrawals.length > 0 && <section>
        <h2>Closure requests</h2>
        <AdminDataTable title="Closure requests" searchable={false} pageSize={6}
          columns={['Requested', 'Status', 'Amount']} numeric={[2]} compact={[1]}
          rows={member.withdrawals.map(row => {
            const status = row.status.charAt(0) + row.status.slice(1).toLowerCase()
            return {
              key: row.id, searchText: '',
              cells: [
                <span key="date">{row.requestedAt.toLocaleDateString('en-NG', { dateStyle: 'medium' })}
                  <small className="admin-narrow">{status}</small></span>,
                status, formatCurrency(row.requestedAmount),
              ],
              details: <dl className="admin-facts">
                <div><dt>Requested</dt><dd>{formatDateTime(row.requestedAt)}</dd></div>
                {row.reviewedAt && <div><dt>Reviewed</dt><dd>{formatDateTime(row.reviewedAt)}</dd></div>}
                {row.closureDate && <div><dt>Settlement target</dt><dd>{formatDateTime(row.closureDate)}</dd></div>}
              </dl>,
            }
          })} />
      </section>}
    </div>
  )
}
