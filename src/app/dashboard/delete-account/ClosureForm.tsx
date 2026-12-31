'use client'

import { useState } from 'react'
import { useFormStatus } from 'react-dom'

export function ClosureForm({ action, account }: {
  action: (data: FormData) => Promise<void>
  account: { bank: string; number: string; name: string } | null
}) {
  const [savedBank, setSavedBank] = useState(!!account)
  return (
    <form action={action} className="member-form">
      <fieldset>
        <legend>Payout account</legend>
        {account && (
          <>
            <label className="member-choice">
              <input type="radio" name="useProfileBank" value="yes"
                checked={savedBank} onChange={() => setSavedBank(true)} />
              <span>{account.bank} {account.number}<small>{account.name}</small></span>
            </label>
            <label className="member-choice">
              <input type="radio" name="useProfileBank" value="no"
                checked={!savedBank} onChange={() => setSavedBank(false)} />
              Use another account
            </label>
          </>
        )}
        {!account && <input type="hidden" name="useProfileBank" value="no" />}
        {!savedBank && <div className="member-fields">
          <label>Bank name<input className="settings-input" name="payoutBankName" required /></label>
          <label>Account number<input className="settings-input" name="payoutAccountNumber" inputMode="numeric"
            minLength={10} required /></label>
          <label>Account name<input className="settings-input" name="payoutAccountName" required /></label>
        </div>}
      </fieldset>
      <label>Reason (optional)<textarea name="reason" rows={3} className="settings-input" /></label>
      <label className="member-choice">
        <input type="checkbox" name="consent" value="yes" required />
        I consent to full membership withdrawal, understand that settlement can take up to three months
        after approval, and confirm my payout bank details are correct.
      </label>
      <SendRequest />
    </form>
  )
}

function SendRequest() {
  const { pending } = useFormStatus()
  return <button className="btn-secondary" disabled={pending} type="submit">
    {pending ? 'Sending...' : 'Request membership closure'}
  </button>
}
