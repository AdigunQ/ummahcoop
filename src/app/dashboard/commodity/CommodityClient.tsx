'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { commodityAmounts, commodityName } from '@/lib/commodity-display'
import { AdminHeading } from '@/components/admin/admin-ui'
import { useListFilters } from '@/components/admin/list-controls'
import { Amount, BalanceStrip, DetailRows, Drawer, readable, RepaymentHistory, RequestList, shortDate } from '@/components/member/account-ui'

export type CommodityRecord = {
  id: string
  itemCategory: string
  itemModel?: string | null
  preferredBudget: number
  notes: string | null
  status: string
  createdAt: string
  adminQuotedPrice: number | null
  adminApprovedMonths: number | null
  adminMonthlyRepayment: number | null
  adminFeedback: string | null
  repayments: { id: string; amount: number; date: string }[]
}
function cost(request: CommodityRecord) {
  if (request.status === 'APPROVED') return {
    label: 'Purchase cost', value: request.adminQuotedPrice, fallback: 'Not recorded',
  }
  if (request.adminQuotedPrice != null) return { label: 'Quoted cost', value: request.adminQuotedPrice }
  if (request.preferredBudget > 0) return { label: 'Requested budget', value: request.preferredBudget }
  return { label: undefined, value: null, fallback: request.status === 'PENDING' ? 'Awaiting quote' : undefined }
}

type Result = { success?: boolean; error?: string }

export default function CommodityClient({
  requests,
  totals,
  submitAction,
  cancelAction,
}: {
  requests: CommodityRecord[]
  totals: { collected: number; paid: number; outstanding: number; period: string | null }
  submitAction: (data: FormData) => Promise<Result>
  cancelAction: (data: FormData) => Promise<Result>
}) {
  const router = useRouter()
  const { update } = useListFilters()
  const [createOpen, setCreateOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = requests.find((request) => request.id === selectedId)
  const selectedCost = selected && cost(selected)
  const account = selected?.status === 'APPROVED' ? commodityAmounts(selected.adminQuotedPrice, selected.repayments) : null
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [draft, setDraft] = useState({ itemName: '', preferredPrice: '', notes: '' })
  function openNew() {
    setError('')
    setCreateOpen(true)
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const result = await submitAction(data)
      if (result.error) {
        setError(result.error)
        return
      }
      setCreateOpen(false)
      setDraft({ itemName: '', preferredPrice: '', notes: '' })
      update({ status: '' })
      setNotice('Request sent. Your admin will contact you with the next steps.')
      router.refresh()
    } catch {
      setError('Your request could not be sent. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  async function cancel() {
    if (!selected || busy) return
    const data = new FormData()
    data.set('requestId', selected.id)
    setBusy(true)
    setError('')
    try {
      const result = await cancelAction(data)
      if (result.error) {
        setError(result.error)
        return
      }
      setSelectedId(null)
      setConfirmCancel(false)
      setNotice('Request cancelled.')
      router.refresh()
    } catch {
      setError('Unable to cancel this request. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="admin-page member-page">
      <AdminHeading title="Commodity" actions={
        <button type="button" className="btn-primary" onClick={openNew}>Request commodity</button>
      } />
      <BalanceStrip {...totals} label="Purchase cost" />
      {!!(totals.collected || totals.paid || totals.outstanding) &&
        <Link className="admin-inline-link" href="/dashboard/history?view=member">View monthly deductions</Link>}
      {notice && <p className="admin-success" role="status">{notice}</p>}
      <RequestList title="Commodity requests"
        empty="Your requests, quotes and repayment terms will appear here."
        onOpen={id => { setSelectedId(id); setError(''); setConfirmCancel(false) }}
        rows={requests.map(request => {
          const { label, value, fallback } = cost(request)
          return {
            id: request.id, title: commodityName(request), date: request.createdAt, status: request.status,
            detail: label, amount: value != null ? <Amount value={value} /> : fallback,
          }
        })} />
      <Drawer
        open={createOpen}
        onClose={() => {
          setCreateOpen(false)
          setError('')
        }}
        title="Request commodity"
        busy={busy}
      >
        <form method="post" onSubmit={submit} className="account-form">
          <label>
            Item
            <input
              autoFocus
              className="settings-input"
              name="itemName"
              value={draft.itemName}
              onChange={(e) => setDraft({ ...draft, itemName: e.target.value })}
              placeholder="e.g. A refrigerator"
              maxLength={160}
              required
              disabled={busy}
            />
          </label>
          <label>
            Preferred budget (optional)
            <div className="account-currency-input">
              <span>₦</span>
              <input
                className="settings-input"
                name="preferredPrice"
                type="number"
                min="0"
                step="0.01"
                value={draft.preferredPrice}
                onChange={(e) => setDraft({ ...draft, preferredPrice: e.target.value })}
                placeholder="0.00"
                disabled={busy}
              />
            </div>
          </label>
          <label>
            Description (optional)
            <textarea
              className="settings-input"
              name="notes"
              rows={4}
              value={draft.notes}
              onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
              placeholder="Brand, model, quantity or other details"
              maxLength={2000}
              disabled={busy}
            />
          </label>
          {error && (
            <p role="alert" className="account-error">
              {error}
            </p>
          )}
          <div className="account-form-footer">
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => setCreateOpen(false)}
            >
              Back
            </button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? 'Sending...' : 'Send commodity request'}
            </button>
          </div>
        </form>
      </Drawer>
      <Drawer
        open={!!selected}
        onClose={() => setSelectedId(null)}
        title={selected ? commodityName(selected) : 'Request details'}
        subtitle={selected ? `Requested ${shortDate(selected.createdAt)}` : undefined}
        busy={busy}
      >
        {selected && (
          <>
            <p>{readable(selected.status)}</p>
            {selectedCost?.label && (
              <div className="account-detail-amount">
                <span>{selectedCost.label}</span>
                <strong>{selectedCost.value != null ? <Amount value={selectedCost.value} /> : selectedCost.fallback}</strong>
              </div>
            )}
            <DetailRows rows={[
              ...(selected.adminApprovedMonths ? [{ label: 'Repayment term', value: selected.adminApprovedMonths + ' months' }] : []),
              ...(selected.adminMonthlyRepayment != null ? [{ label: 'Monthly repayment', value: <Amount value={selected.adminMonthlyRepayment} /> }] : []),
              ...(account ? [
                { label: 'Repaid', value: <Amount value={account.paid} /> },
                { label: 'Outstanding', value: account.outstanding === null ? 'Not recorded' : <Amount value={account.outstanding} /> },
              ] : []),
              ...(selected.notes ? [{ label: 'Your notes', value: selected.notes }] : []),
            ]} />
            {selected.adminFeedback && (
              <section className="account-inset">
                <h3>From your admin</h3>
                <p>{selected.adminFeedback}</p>
              </section>
            )}
            <RepaymentHistory payments={selected.repayments} />
            {error && (
              <p role="alert" className="account-error">
                {error}
              </p>
            )}
            {selected.status === 'PENDING' && (
              <div className="account-form-footer">
                {confirmCancel ? (
                  <div className="account-confirm">
                    <p>Cancel this request? You can submit a new one later.</p>
                    <div>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={busy}
                        onClick={() => setConfirmCancel(false)}
                      >
                        Keep request
                      </button>
                      <button
                        type="button"
                        className="account-danger-button"
                        disabled={busy}
                        onClick={cancel}
                      >
                        {busy ? 'Cancelling…' : 'Confirm cancellation'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="account-text-danger"
                    onClick={() => setConfirmCancel(true)}
                  >
                    Cancel request
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </Drawer>
    </div>
  )
}
