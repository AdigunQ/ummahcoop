'use client'

import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { ArrowRight } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { toast } from 'react-hot-toast'
import { AuthShell } from '@/components/public/auth-shell'
import { DeductionEstimate, savingsAmount } from '@/components/public/deduction-estimate'
import { EntryField } from '@/components/public/entry-field'
import { registerPayloadSchema } from '@/lib/registration'

const plans = [
  ['THRIFT', 'Thrift', 'savings'],
  ['SPECIAL', 'Special', 'savings'],
  ['BOTH', 'Both', 'plans'],
] as const
type SavingsPlan = (typeof plans)[number][0]
const initialForm = {
  staffId: '', name: '', password: '', confirmPassword: '',
  savingsPlan: '' as SavingsPlan | '', thriftAmount: '', specialAmount: '',
}
type Field = keyof typeof initialForm
type FormErrors = Partial<Record<Field, string>>

export default function RegisterPage() {
  const router = useRouter()
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  const [isLoading, setIsLoading] = useState(false)
  const [form, setForm] = useState(initialForm)
  const [errors, setErrors] = useState<FormErrors>({})
  const [failure, setFailure] = useState('')

  const usesThrift = form.savingsPlan === 'THRIFT' || form.savingsPlan === 'BOTH'
  const usesSpecial = form.savingsPlan === 'SPECIAL' || form.savingsPlan === 'BOTH'
  const thrift = usesThrift ? savingsAmount(form.thriftAmount) : 0
  const special = usesSpecial ? savingsAmount(form.specialAmount) : 0
  const savings = form.savingsPlan && thrift !== null && special !== null
    ? (Math.round(thrift * 100) + Math.round(special * 100)) / 100
    : null

  function field(id: Exclude<Field, 'savingsPlan'>) {
    return {
      id, value: form[id], error: errors[id],
      onChange: (event: ChangeEvent<HTMLInputElement>) => {
        const value = event.target.value
        setForm(current => ({ ...current, [id]: value }))
        setErrors(current => ({ ...current, [id]: undefined }))
        setFailure('')
      },
    }
  }

  function amountField(id: 'thriftAmount' | 'specialAmount') {
    return {
      ...field(id),
      currency: true,
      inputMode: 'decimal' as const,
      autoComplete: 'off',
      onBlur: () => {
        const amount = savingsAmount(form[id])
        if (amount !== null) setForm(current => ({ ...current, [id]: amount.toLocaleString('en-NG') }))
      },
    }
  }

  function choosePlan(savingsPlan: SavingsPlan) {
    setForm(current => ({ ...current, savingsPlan }))
    setErrors(current => ({ ...current, savingsPlan: undefined, thriftAmount: undefined, specialAmount: undefined }))
    setFailure('')
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!ready || isLoading) return
    setFailure('')
    const parsed = registerPayloadSchema.safeParse({
      ...form,
      thriftAmount: usesThrift ? thrift ?? undefined : undefined,
      specialAmount: usesSpecial ? special ?? undefined : undefined,
    })
    if (!parsed.success) {
      const nextErrors: FormErrors = {}
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as Field
        nextErrors[key] ||= issue.message
      }
      const invalidAmount = 'Enter a valid monthly amount.'
      if (thrift === null && form.thriftAmount) nextErrors.thriftAmount = invalidAmount
      if (special === null && form.specialAmount) nextErrors.specialAmount = invalidAmount
      setErrors(nextErrors)
      const first = Object.keys(initialForm).find(key => nextErrors[key as Field])
      if (first) event.currentTarget.querySelector<HTMLInputElement>('[name="' + first + '"]')?.focus()
      return
    }
    setErrors({})
    setIsLoading(true)
    try {
      const response = await fetch('/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) {
        setFailure(result.error || 'Registration failed. Please try again.')
        setIsLoading(false)
        return
      }
      toast.success('Application sent. You can sign in after approval.')
      router.push('/login')
    } catch {
      setFailure('Could not send your application. Please try again.')
      setIsLoading(false)
    }
  }

  return (
    <AuthShell registration>
      <form className="registration" method="post" onSubmit={onSubmit} noValidate>
        <div className="entry-intro">
          <h1>Join Ummah Coop</h1>
          <p>Sign in once an admin approves your application.</p>
        </div>
        <fieldset className="registration-layout" disabled={!ready || isLoading}>
          <div className="entry-fields">
            <div className="entry-pair">
              <EntryField {...field('staffId')} label="Staff ID" testId="register-staffid-input"
                autoComplete="username" autoCapitalize="none" spellCheck={false} />
              <EntryField {...field('name')} label="Full name" testId="register-name-input" autoComplete="name" />
            </div>
            <div className="entry-pair">
              <EntryField {...field('password')} label="Create password" testId="register-password-input"
                type="password" minLength={6} placeholder="6+ characters" autoComplete="new-password" />
              <EntryField {...field('confirmPassword')} label="Confirm password" testId="register-confirm-password-input"
                type="password" minLength={6} autoComplete="new-password" />
            </div>
            <fieldset className="plan-selector" aria-describedby={errors.savingsPlan ? 'plan-error' : undefined}>
              <legend>Savings plan</legend>
              <div>
                {plans.map(([value, label, suffix]) => (
                  <label key={value}>
                    <input type="radio" name="savingsPlan" data-testid="register-savings-plan" value={value}
                      aria-label={`${label} ${suffix}`} checked={form.savingsPlan === value} onChange={() => choosePlan(value)} required />
                    <span>{label}<span className="plan-suffix"> {suffix}</span></span>
                  </label>
                ))}
              </div>
              {errors.savingsPlan && <p className="entry-error" id="plan-error" role="alert">{errors.savingsPlan}</p>}
            </fieldset>
            {form.savingsPlan && <div className="entry-pair">
              {usesThrift && <EntryField {...amountField('thriftAmount')} label="Monthly thrift"
                testId="register-thrift-amount-input" />}
              {usesSpecial && <EntryField {...amountField('specialAmount')} label="Monthly special"
                testId="register-special-amount-input" />}
            </div>}
          </div>
          <div className="registration-review">
            <DeductionEstimate savings={savings} compact
              message={!form.savingsPlan ? <p>Choose a savings plan to enter your monthly amount.</p> : undefined} />
            {failure && <p className="entry-error" role="alert">{failure}</p>}
            <button type="submit" data-testid="register-submit-button" className="btn-primary" aria-busy={isLoading}>
              {isLoading ? 'Sending application...' : 'Send application'}
              <ArrowRight size={20} aria-hidden="true" />
            </button>
          </div>
        </fieldset>
      </form>
    </AuthShell>
  )
}
