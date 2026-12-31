'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { Minus, Plus } from 'lucide-react'
import { calculateMemberFees } from '@/lib/member-fees'
import { formatCurrency } from '@/lib/utils'

const first = calculateMemberFees(true)
const recurring = calculateMemberFees(false)
const step = 5000
const maxAmount = 1_000_000_000

export function savingsAmount(input: string) {
  const text = input.trim()
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(text)) return null
  const value = Number(text.replaceAll(',', ''))
  return value > 0 && value <= maxAmount ? value : null
}

export function DeductionEstimate({ savings, children, compact = false, message }: {
  savings: number | null
  children?: ReactNode
  compact?: boolean
  message?: ReactNode
}) {
  const monthly = children ?? (savings === null ? null : formatCurrency(savings))
  return (
    <section className="deduction-estimate" aria-labelledby="estimate-title">
      <h2 id="estimate-title" className={compact ? 'sr-only' : undefined}>Deduction estimate</h2>
      <dl className="estimate-lines">
        {monthly && <div>
          <dt>{children ? <label htmlFor="monthly-savings">Monthly savings</label> : 'Monthly savings'}</dt>
          <dd>{monthly}</dd>
        </div>}
        <div><dt>Monthly fee</dt><dd>{formatCurrency(recurring.monthlyCharges)}</dd></div>
        <div><dt>One-time form fee</dt><dd>{formatCurrency(first.newMemberFee)}</dd></div>
      </dl>
      <div className="estimate-result" aria-live="polite" aria-atomic="true">
        {savings === null
          ? message ?? <p>Enter your monthly savings to see your deductions.</p>
          : <dl className="estimate-totals">
              <div><dt>First month</dt><dd>{formatCurrency(savings + first.memberFee)}</dd></div>
              <div><dt>Each month after</dt><dd>{formatCurrency(savings + recurring.memberFee)}</dd></div>
            </dl>}
      </div>
    </section>
  )
}

export function DeductionCalculator() {
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  const [input, setInput] = useState('20,000')
  const savings = savingsAmount(input)
  const invalid = savings === null && input !== ''
  function adjust(change: number) {
    if (invalid) return
    setInput(((savings ?? 0) + change).toLocaleString('en-NG'))
  }
  return (
    <DeductionEstimate savings={savings}
      message={invalid ? <p className="entry-error" id="monthly-error">Enter a valid savings amount.</p> : undefined}>
      <div className="estimate-stepper">
        <button type="button" disabled={!ready || savings === null || savings <= step} onClick={() => adjust(-step)}
          aria-label="Reduce savings by ₦5,000"><Minus size={19} aria-hidden /></button>
        <span>
          <span aria-hidden>₦</span>
          <input id="monthly-savings" inputMode="decimal" value={input} disabled={!ready} autoComplete="off"
            size={Math.min(18, Math.max(1, input.length))}
            aria-invalid={invalid} aria-describedby={invalid ? 'monthly-error' : undefined}
            onChange={event => setInput(event.target.value)}
            onBlur={() => { if (savings !== null) setInput(savings.toLocaleString('en-NG')) }} />
        </span>
        <button type="button" disabled={!ready || invalid || (savings ?? 0) + step > maxAmount} onClick={() => adjust(step)}
          aria-label="Increase savings by ₦5,000"><Plus size={19} aria-hidden /></button>
      </div>
    </DeductionEstimate>
  )
}
