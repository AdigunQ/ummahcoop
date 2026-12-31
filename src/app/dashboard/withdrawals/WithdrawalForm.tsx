'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AdminHeading } from '@/components/admin/admin-ui'
import { Amount, DetailRows, Drawer, RequestList, readable, shortDate } from '@/components/member/account-ui'
import { submitWithdrawalRequest } from './actions'

type Withdrawal = {
  id: string
  source: string
  requestedAmount: number
  approvedAmount: number | null
  status: string
  reason: string | null
  requestedAt: string
  reviewedAt: string | null
  payoutBankName: string | null
  payoutAccountNumber: string | null
  payoutAccountName: string | null
}
export default function WithdrawalForm({
  member,
  isOctober,
  nextOctoberYear,
}: {
  member: {
    balance: number
    specialBalance: number
    bankName: string | null
    bankAccountName: string | null
    bankAccountNumber: string | null
    withdrawals: Withdrawal[]
  }
  isOctober: boolean
  nextOctoberYear: number
}) {
  const router = useRouter()
  const [review, setReview] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = member.withdrawals.find((request) => request.id === selectedId)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const pending = member.withdrawals.find((request) => request.status === 'PENDING')
  const canRequest = isOctober && member.specialBalance > 0 && !pending
  const bankReady = !!(member.bankName && member.bankAccountNumber && member.bankAccountName)
  async function submit() {
    if (busy || !canRequest) return
    setBusy(true)
    setError('')
    const data = new FormData()
    data.set('source', 'SPECIAL_SAVINGS')
    data.set('reason', reason)
    try {
      const result = await submitWithdrawalRequest(data)
      if (result.error) {
        setError(result.error)
        return
      }
      setReview(false)
      setReason('')
      setNotice('Withdrawal requested. Your admin will review it before payment.')
      router.refresh()
    } catch {
      setError('Unable to send your request. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  const bankHref = '/dashboard/profile?view=member&section=bank'
  return (
    <div className="admin-page member-page">
      <AdminHeading title="Withdraw funds" actions={canRequest && (
        <button type="button" className="btn-primary" onClick={() => { setError(''); setReview(true) }}>
          Review withdrawal
        </button>
      )} />
      {notice && <p className="admin-success" role="status">{notice}</p>}
      <section className="member-columns" aria-label="Withdrawal options">
        <div className="member-option">
          <h2>Special savings</h2>
          <strong><Amount value={member.specialBalance} /></strong>
          {pending ? <button type="button" className="admin-inline-link" onClick={() => setSelectedId(pending.id)}>
            View pending request
          </button> : <p>{!isOctober
            ? 'Full balance available in October ' + nextOctoberYear + '.'
            : canRequest ? 'You can request the full balance this month.' : 'No balance to withdraw this month.'}</p>}
        </div>
        <div className="member-option">
          <h2>Thrift savings</h2>
          <strong><Amount value={member.balance} /></strong>
          <p>Only available when you close your membership.</p>
          <Link href="/dashboard/delete-account?view=member" className="admin-inline-link">Membership closure</Link>
        </div>
      </section>
      <section className="member-section">
        <div className="admin-panel-heading">
          <h2>Payout account</h2>
          <Link href={bankHref} className="admin-inline-link">{bankReady ? 'Edit bank details' : 'Add bank details'}</Link>
        </div>
        {bankReady ? <dl className="member-facts">
          <div><dt>Bank</dt><dd>{member.bankName}</dd></div>
          <div><dt>Account number</dt><dd>{member.bankAccountNumber}</dd></div>
          <div><dt>Account name</dt><dd>{member.bankAccountName}</dd></div>
        </dl> : <p className="admin-form-note">Add a bank account to receive your withdrawal.</p>}
      </section>
      <RequestList title="Withdrawal history" onOpen={setSelectedId}
        rows={member.withdrawals.map(request => ({
          id: request.id, title: request.source === 'SPECIAL_SAVINGS' ? 'Special savings' : 'Thrift savings',
          date: request.requestedAt, status: request.status, amount: <Amount value={request.requestedAmount} />,
        }))} />
      <Drawer
        open={review}
        onClose={() => setReview(false)}
        title="Review withdrawal"
        busy={busy}
      >
        <div className="account-detail-amount">
          <span>Amount requested</span>
          <strong>
            <Amount value={member.specialBalance} />
          </strong>
        </div>
        <DetailRows
          rows={[
            { label: 'From', value: 'Special savings' },
            { label: 'Bank', value: member.bankName },
            { label: 'Account number', value: member.bankAccountNumber },
            { label: 'Account name', value: member.bankAccountName },
          ]}
        />
        {!bankReady && (
          <p className="account-error">
            Your bank details are incomplete.{' '}
            <Link href={bankHref}>Update bank details</Link> so your admin can arrange
            payment.
          </p>
        )}
        <form
          method="post"
          className="account-form"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <label>
            Note to admin (optional)
            <textarea
              className="settings-input"
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              disabled={busy}
            />
          </label>
          <p className="account-caption">
            This sends a request for approval. It does not transfer money immediately.
          </p>
          {error && (
            <p className="account-error" role="alert">
              {error}
            </p>
          )}
          <div className="account-form-footer">
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => setReview(false)}
            >
              Back
            </button>
            <button type="submit" className="btn-primary" disabled={busy || !canRequest}>
              {busy ? 'Sending…' : 'Request withdrawal'}
            </button>
          </div>
        </form>
      </Drawer>
      <Drawer
        open={!!selected}
        onClose={() => setSelectedId(null)}
        title="Withdrawal details"
        subtitle={selected ? shortDate(selected.requestedAt) : undefined}
      >
        {selected && (
          <>
            <p>{readable(selected.status)}</p>
            <div className="account-detail-amount">
              <span>Requested amount</span>
              <strong>
                <Amount value={selected.requestedAmount} />
              </strong>
            </div>
            <DetailRows
              rows={[
                {
                  label: 'Savings account',
                  value:
                    selected.source === 'SPECIAL_SAVINGS' ? 'Special savings' : 'Thrift savings',
                },
                {
                  label: 'Approved amount',
                  value:
                    selected.approvedAmount != null ? (
                      <Amount value={selected.approvedAmount} />
                    ) : (
                      'Not approved'
                    ),
                },
                {
                  label: 'Reviewed',
                  value: selected.reviewedAt ? shortDate(selected.reviewedAt) : 'Awaiting review',
                },
                { label: 'Payout bank', value: selected.payoutBankName },
                { label: 'Account number', value: selected.payoutAccountNumber },
                { label: 'Account name', value: selected.payoutAccountName },
                { label: 'Your note', value: selected.reason || 'None' },
              ]}
            />
            <p className="account-caption">
              Approval status is not confirmation that your bank has received payment.
            </p>
          </>
        )}
      </Drawer>
    </div>
  )
}
