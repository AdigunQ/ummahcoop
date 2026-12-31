'use client'

import { useRef, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { AdminHeading } from '@/components/admin/admin-ui'
import { SmartSelect } from '@/components/ui/smart-select'
import toast from 'react-hot-toast'
import { formatCurrency } from '@/lib/utils'
import { LOAN_REQUEST_POLICY } from '@/lib/loan-request'
import { submitLoanRequest } from './actions'

type LoanRequestFormProps = {
  member: {
    staffId: string | null
    bankName: string | null
    bankAccountName: string | null
    bankAccountNumber: string | null
    balance: number
    status: string
  }
  recentLoans: { status: string }[]
  loanEligibility: number
  monthsServed: number
  canSubmit: boolean
  hasBankDetails: boolean
}

export function LoanRequestForm({
  member,
  recentLoans,
  loanEligibility,
  monthsServed,
  canSubmit,
  hasBankDetails,
}: LoanRequestFormProps) {
  const router = useRouter()
  const [step, setStep] = useState(0)
  const [draft, setDraft] = useState({
    loanType: 'Personal',
    duration: '6',
    amount: '',
    purpose: '',
    guarantor1StaffId: '',
    guarantor2StaffId: '',
  })
  const [acknowledged, setAcknowledged] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const stepTitle = useRef<HTMLHeadingElement>(null)
  const enabled = canSubmit && hasBankDetails && loanEligibility > 0 && !sent
  const eligibilityMessage =
    member.status !== 'ACTIVE'
      ? 'Your membership must be active before you can apply.'
      : monthsServed < LOAN_REQUEST_POLICY.minTenureMonths
        ? `Loans are available after ${LOAN_REQUEST_POLICY.minTenureMonths} months of membership. You have completed ${monthsServed} months.`
        : loanEligibility <= 0
          ? 'Only members with a thrift savings balance can apply.'
          : recentLoans.some(loan => loan.status === 'AWAITING_DISBURSEMENT')
            ? 'Your loan is approved and waiting for transfer. No repayments are due yet.'
          : recentLoans.some((loan) => loan.status === 'PENDING')
            ? 'Your loan application is under review.'
            : 'Repay your outstanding loan before applying again.'
  const amount = Number(draft.amount) || 0
  const fee = (amount * LOAN_REQUEST_POLICY.adminChargePercent) / 100
  function change(key: keyof typeof draft, value: string) {
    setAcknowledged(false)
    setDraft((current) => ({ ...current, [key]: value }))
    setError('')
  }
  function move(next: number) {
    setStep(next)
    setError('')
    requestAnimationFrame(() => stepTitle.current?.focus())
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!enabled || busy) return
    if (step === 0) {
      if (
        !Number.isInteger(amount) ||
        amount <= 0 ||
        amount > loanEligibility ||
        !draft.purpose.trim()
      ) {
        setError('Enter an amount within your limit and tell us what the loan is for.')
        return
      }
      move(1)
      return
    }
    if (step === 1) {
      const ids = [draft.guarantor1StaffId, draft.guarantor2StaffId].map((value) =>
        value.trim().toUpperCase()
      )
      if (
        ids.some((id) => !id) ||
        ids[0] === ids[1] ||
        ids.includes((member.staffId || '').toUpperCase())
      ) {
        setError('Provide two different members as guarantors. You cannot be your own guarantor.')
        return
      }
      move(2)
      return
    }
    if (!acknowledged) return
    setBusy(true)
    setError('')
    const data = new FormData()
    Object.entries(draft).forEach(([key, value]) => data.set(key, value))
    data.set('acknowledgement', 'on')
    try {
      const result = await submitLoanRequest(data)
      if (result?.error) {
        setError(result.error)
        return
      }
      setSent(true)
      toast.success('Loan request sent for review.')
      router.refresh()
    } catch {
      setError('We could not send your request. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  const loanHref = '/dashboard/my-loans?view=member'
  const steps = ['Loan details', 'Guarantors', 'Review application']
  const fields = ['guarantor1StaffId', 'guarantor2StaffId'] as const

  return (
    <div className="admin-page member-page">
      <AdminHeading title="Apply for loan" actions={!sent &&
        <Link href={loanHref} className="btn-ghost">My loans</Link>} />
      {sent ? (
        <section className="member-option" role="status">
          <h2>Application sent</h2>
          <p>Your {formatCurrency(amount)} request is awaiting review.</p>
          <Link href={loanHref} className="btn-primary">View my loans</Link>
        </section>
      ) : !enabled ? (
        <section className="member-option" role="status">
          <h2>Before you apply</h2>
          {(!canSubmit || loanEligibility <= 0) && <p>{eligibilityMessage}</p>}
          {!hasBankDetails && <>
            <p>Add a payout account before applying.</p>
            <Link className="admin-inline-link" href="/dashboard/profile?view=member&section=bank">Add bank details</Link>
          </>}
        </section>
      ) : (
        <form method="post" onSubmit={submit} className="member-form">
          <header className="admin-panel-heading">
            <h2 ref={stepTitle} tabIndex={-1}>{steps[step]}</h2>
            <span className="admin-form-note">Step {step + 1} of {steps.length}</span>
          </header>
          {step === 0 && <>
            <dl className="member-facts">
              <div><dt>Thrift savings</dt><dd>{formatCurrency(member.balance)}</dd></div>
              <div><dt>Loan limit</dt><dd className="member-total">{formatCurrency(loanEligibility)}</dd></div>
            </dl>
            <div className="member-fields">
              <label className="member-span">Amount requested (₦)
                <input className="settings-input" name="amount" type="number" min={1} step={1}
                  max={Math.floor(loanEligibility)} required value={draft.amount}
                  onChange={event => change('amount', event.target.value)} />
              </label>
              <div className="member-field">
                <span>Loan type</span>
                <SmartSelect name="loanType" label="Loan type" value={draft.loanType}
                  onChange={value => change('loanType', value)}
                  options={['Personal', 'Emergency', 'Education', 'Welfare', 'Project', 'Other']} />
              </div>
              <div className="member-field">
                <span>Repayment period</span>
                <SmartSelect name="duration" label="Repayment period" value={draft.duration}
                  onChange={value => change('duration', value)}
                  options={[3, 6, 9, 12, 18, 24].map(value => ({ value: String(value), label: value + ' months' }))} />
              </div>
              <label className="member-span">Purpose of loan
                <textarea className="settings-input" name="purpose" required rows={3}
                  value={draft.purpose} onChange={event => change('purpose', event.target.value)} />
              </label>
            </div>
          </>}
          {step === 1 && <>
            <p>Choose two other members. An admin will contact them to confirm their agreement.</p>
            <div className="member-fields">
              {fields.map((key, index) => (
                <label key={key}>Guarantor {index + 1} Staff ID
                  <input className="settings-input" name={key} value={draft[key]}
                    onChange={event => change(key, event.target.value)} required />
                </label>
              ))}
            </div>
          </>}
          {step === 2 && <>
            <dl className="member-facts">
              <ReviewRow label="Loan amount" value={formatCurrency(amount)} />
              <ReviewRow label={'Admin fee (' + LOAN_REQUEST_POLICY.adminChargePercent + '%)'} value={formatCurrency(fee)} />
              <ReviewRow label="Total repayable" value={formatCurrency(amount + fee)} />
              <ReviewRow label="Repayment period" value={draft.duration + ' months'} />
              <ReviewRow label="Loan type" value={draft.loanType} />
              <ReviewRow label="Purpose" value={draft.purpose} />
              {fields.map((key, index) => <ReviewRow key={key} label={'Guarantor ' + (index + 1)} value={draft[key]} />)}
              <ReviewRow label="Bank" value={member.bankName} />
              <ReviewRow label="Account number" value={member.bankAccountNumber} />
              <ReviewRow label="Account name" value={member.bankAccountName} />
            </dl>
            <div className="member-actions">
              <button type="button" onClick={() => move(0)} disabled={busy}>Change loan details</button>
              <button type="button" onClick={() => move(1)} disabled={busy}>Change guarantors</button>
            </div>
            <label className="member-choice">
              <input type="checkbox" name="acknowledgement" checked={acknowledged} required disabled={busy}
                onChange={event => setAcknowledged(event.target.checked)} />
              I hereby declare that the information provided is true and correct. I agree to abide by the rules of
              the cooperative society and authorize the deduction of loan repayments from my salary.
            </label>
          </>}
          {error && <p role="alert">{error}</p>}
          <footer className="member-footer">
            {step > 0 && <button type="button" className="btn-ghost" disabled={busy} onClick={() => move(step - 1)}>Back</button>}
            <button type="submit" disabled={busy || (step === 2 && !acknowledged)} className="btn-primary">
              {busy ? 'Sending...' : step === 0 ? 'Choose guarantors' : step === 1 ? 'Review application' : 'Send application'}
            </button>
          </footer>
        </form>
      )}
    </div>
  )
}

function ReviewRow({ label, value }: { label: string; value: string | null }) {
  return <div><dt>{label}</dt><dd>{value}</dd></div>
}
