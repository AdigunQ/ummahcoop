import type { ReactNode } from 'react'
import Link from 'next/link'
import { UmmahWordmark } from '@/components/brand/ummah-logo'
import { ThemeToggle } from '@/components/theme-toggle'
import { MemberHelp } from './member-help'
import { SavingsFeature } from './savings-pass'

const features = {
  home: {
    title: 'Save through payroll',
    description: 'Choose how much to set aside from your salary each month.',
  },
  login: {
    title: 'Your savings at a glance',
    description: 'Check your monthly deductions, savings balance and repayments.',
  },
  register: {
    title: 'Choose how you save',
    description: 'Set a monthly amount for thrift savings, special savings or both.',
  },
}

type Page = keyof typeof features

export function PublicShell({ children, page }: { children: ReactNode; page: Page }) {
  const home = page === 'home'
  return (
    <div className="shell-v2 public-site" data-page={page}>
      <a className="skip-link" href={home ? '#main-content' : '#auth-form'}>
        {home ? 'Skip to content' : 'Skip to form'}
      </a>
      <header className="public-bar">
        <div className="public-width">
          <Link className="v-wordmark" href="/" aria-label={home ? 'Ummah Coop home' : 'Back to home'}
            data-testid={home ? undefined : 'login-back-home'}>
            <UmmahWordmark />
          </Link>
          <nav aria-label="Main navigation">
            {home && <MemberHelp />}
            {page === 'login' && <Link href="/register" data-testid="login-register-link">
              <span>New member?</span> <strong>Register</strong>
            </Link>}
            {page === 'register' && <Link href="/login" data-testid="register-login-link">
              <span>Already a member?</span> <strong>Sign in</strong>
            </Link>}
            <ThemeToggle className="public-theme" />
          </nav>
        </div>
      </header>
      <SavingsFeature {...features[page]} />
      <main tabIndex={-1} className="public-width public-main" id={home ? 'main-content' : 'auth-form'}
        aria-label={home ? undefined : page === 'register' ? 'Member registration' : 'Member sign in'}>
        {children}
      </main>
      <footer className="public-width public-footer">
        <span>&copy; {new Date().getFullYear()} Ummah Coop</span>
        {page === 'register' && <MemberHelp />}
        {page === 'login' && <Link href="/">Home</Link>}
      </footer>
    </div>
  )
}

export function AuthShell({ children, registration = false }: {
  children: ReactNode
  registration?: boolean
}) {
  return <PublicShell page={registration ? 'register' : 'login'}>{children}</PublicShell>
}
