'use client'

import { useEffect, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { signIn } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { toast } from 'react-hot-toast'
import { EntryField } from '@/components/public/entry-field'
import { MemberHelp } from '@/components/public/member-help'
import { AuthShell } from '@/components/public/auth-shell'

function getLoginErrorMessage(error?: string | null) {
  if (!error || error === 'undefined') {
    return 'Login failed. Please check your Staff ID and password.'
  }

  const normalized = error.trim()

  if (normalized === 'CredentialsSignin') {
    return 'Invalid Staff ID or password.'
  }

  return normalized
}

export default function LoginPage() {
  const router = useRouter()
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])

  const [isLoading, setIsLoading] = useState(false)
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [failure, setFailure] = useState('')
  const [identifierError, setIdentifierError] = useState<string | null>(null)
  const [passwordError, setPasswordError] = useState<string | null>(null)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const rawError = params.get('error')
    if (!rawError) return

    setFailure(getLoginErrorMessage(rawError))

    params.delete('error')
    const nextQuery = params.toString()
    router.replace(nextQuery ? `/login?${nextQuery}` : '/login')
  }, [router])

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!ready || isLoading) return
    setFailure('')
    setIdentifierError(null)
    setPasswordError(null)

    const trimmedIdentifier = identifier.trim()
    if (!trimmedIdentifier) {
      setIdentifierError('Enter your Staff ID.')
      event.currentTarget.querySelector<HTMLInputElement>('#identifier')?.focus()
      return
    }

    if (!password.trim()) {
      setPasswordError('Enter your password.')
      event.currentTarget.querySelector<HTMLInputElement>('#password')?.focus()
      return
    }

    setIsLoading(true)

    try {
      const result = await signIn('credentials', {
        identifier: trimmedIdentifier,
        password,
        redirect: false,
        callbackUrl: '/dashboard',
      })

      if (!result) {
        setFailure('Login service is unavailable. Please refresh and try again.')
        return
      }

      if (result.error || result.ok === false) {
        setFailure(getLoginErrorMessage(result?.error))
        return
      }

      toast.success('Welcome back')
      window.location.assign('/dashboard')
    } catch {
      setFailure('Could not sign in. Please try again.')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <AuthShell>
      <section className="sign-in">
        <div className="entry-intro">
          <h1>Welcome back</h1>
          <p>Sign in to your Ummah Coop account.</p>
        </div>
        <form method="post" onSubmit={onSubmit} noValidate>
          <fieldset disabled={!ready || isLoading} className="entry-fields">
            <EntryField id="identifier" label="Staff ID" testId="login-identifier-input"
              autoComplete="username" autoCapitalize="none" spellCheck={false}
              value={identifier} error={identifierError ?? undefined}
              onChange={event => {
                setIdentifier(event.target.value)
                setIdentifierError(null)
                setFailure('')
              }} />
            <EntryField id="password" label="Password" type="password" testId="login-password-input"
              autoComplete="current-password" value={password} error={passwordError ?? undefined}
              onChange={event => {
                setPassword(event.target.value)
                setPasswordError(null)
                setFailure('')
              }} />
            {failure && <p className="entry-error" role="alert">{failure}</p>}
            <button type="submit" data-testid="login-submit-button" className="btn-primary" aria-busy={isLoading}>
              {isLoading ? 'Signing in...' : 'Sign in'}
              <ArrowRight size={20} aria-hidden="true" />
            </button>
          </fieldset>
        </form>
        <MemberHelp login />
      </section>
    </AuthShell>
  )
}
