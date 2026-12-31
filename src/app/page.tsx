import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { PublicShell } from '@/components/public/auth-shell'
import { DeductionCalculator } from '@/components/public/deduction-estimate'

export default function HomePage() {
  return (
    <PublicShell page="home">
      <div className="home-intro">
        <div className="home-welcome">
          <h1>Cooperative <span>savings and loans</span></h1>
          <p>Track thrift and special savings, request a loan or commodity, and check your repayments.</p>
          <div className="home-actions">
            <Link className="btn-primary" href="/login" data-testid="hero-sign-in-button">
              Sign in <ArrowRight size={19} aria-hidden />
            </Link>
            <Link className="btn-ghost" href="/register" data-testid="hero-register-button">Register</Link>
          </div>
        </div>
        <DeductionCalculator />
      </div>
    </PublicShell>
  )
}
