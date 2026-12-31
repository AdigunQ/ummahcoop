'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ChevronRight, Eye, EyeOff } from 'lucide-react'
import { formatCurrency, formatDate } from '@/lib/utils'
import { commodityName } from '@/lib/commodity-display'
import { AdminHeading } from '@/components/admin/admin-ui'
import { StatementDownload } from '@/components/member/statement-download'
import { monthLabel, readable } from '@/components/member/account-ui'
import { MemberLedger, type Deductions } from '@/components/member/monthly-ledger'
import { SavingsCard } from './snapshot'
import { memberActions } from './workspace-links'

interface MemberDashboardProps {
  isPrivileged?: boolean
  user: {
    name: string | null
    status: string
    staffId: string | null
    createdAt: string
    balance: number
    specialBalance: number
    monthlyContribution: number | null
    specialContribution: number | null
  }
  deductions: Deductions
  loanSummary: {
    approvedCount: number
    charges?: number
    approvedAmount: number
    paidAmount: number
    outstandingAmount: number
    repaymentStartPeriod: string | null
  }
  commoditySummary: {
    commodityCount: number
    commodityCollected: number
    commodityPaid: number
    commodityOutstanding: number
    commodityRepaymentStartPeriod: string | null
    ledgerPeriod: string | null
  }
  recentPayments: DashboardPayment[]
  recentLoans: DashboardLoan[]
  recentCommodities: {
    id: string
    itemCategory: string | null
    itemModel: string | null
    notes?: string | null
    status: string
    createdAt: string | Date
  }[]
}

export type DashboardPayment = {
  id: string
  type: string
  amount: number
  date: string | Date
  createdAt: string | Date
  status: string
}

export type DashboardLoan = {
  id: string
  purpose: string
  duration: number
  amount: number
  status: string
  createdAt: string | Date
}

function Repayment({ title, href, principal, fees = 0, paid, outstanding, money }: {
  title: 'Loan' | 'Commodity'
  href: string
  principal: number
  fees?: number
  paid: number
  outstanding: number
  money: (amount: number) => string
}) {
  const loan = title === 'Loan'
  if (!principal && !paid && !outstanding) return null
  return (
    <Link href={href} className="member-debt" data-testid={loan ? 'loan-summary' : 'commodity-summary'}>
      <div><h3>{title}</h3><ChevronRight aria-hidden size={18} /></div>
      <dl className="member-facts">
        <div><dt>{loan ? 'Amount received' : 'Purchase cost'}</dt><dd>{principal ? money(principal) : 'Not recorded'}</dd></div>
        {fees > 0 && <div><dt>Admin fee</dt><dd>{money(fees)}</dd></div>}
        <div><dt>Repaid</dt><dd>{money(paid)}</dd></div>
        <div><dt>Outstanding</dt><dd className="member-total">{principal || outstanding ? money(outstanding) : 'Not recorded'}</dd></div>
      </dl>
    </Link>
  )
}

export function MemberDashboard({
  isPrivileged = false, user, deductions, loanSummary, commoditySummary, recentPayments, recentLoans, recentCommodities,
}: MemberDashboardProps) {
  const [showAmounts, setShowAmounts] = useState(true)
  const money = (amount: number) => showAmounts ? formatCurrency(amount) : '••••••'
  const personal = (path: string) => '/dashboard' + path + (isPrivileged ? '?view=member' : '')
  const monthlyThrift = user.monthlyContribution ?? 0
  const monthlySpecial = user.specialContribution ?? 0
  const memberSince = new Date(user.createdAt).toLocaleDateString('en-NG', {
    month: 'short', year: 'numeric', timeZone: 'Africa/Lagos',
  })
  const firstSavings = deductions.filter(row => row.savings > 0).at(-1)
  const requests = [
    ...recentLoans.map(loan => ({
      id: 'loan-' + loan.id, type: 'Loan', detail: loan.purpose, amount: loan.amount,
      status: loan.status, date: loan.createdAt, href: personal('/my-loans'),
    })),
    ...recentCommodities.map(item => ({
      id: 'commodity-' + item.id, type: 'Commodity', detail: commodityName(item),
      amount: null, status: item.status, date: item.createdAt, href: personal('/commodity'),
    })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())

  if (user.status === 'PENDING') return (
    <section className="admin-page member-page">
      <AdminHeading title="Membership under review" />
      <p>You can access your account after an admin approves your registration.</p>
    </section>
  )

  const hasRepayments = !!(loanSummary.approvedAmount || loanSummary.paidAmount || loanSummary.outstandingAmount ||
    commoditySummary.commodityCollected || commoditySummary.commodityPaid || commoditySummary.commodityOutstanding)
  const history = personal('/history')

  return (
    <div className="admin-page member-page" data-testid="member-overview">
      <AdminHeading title="Overview"
        description={<span className="member-meta">
          {user.staffId && <span>Staff ID {user.staffId}</span>}
          <span>Joined {memberSince}</span>
          {firstSavings && <span>First savings: {monthLabel(firstSavings.period)}</span>}
        </span>}
        actions={<StatementDownload className="btn-primary">Download statement</StatementDownload>}
      />
      <SavingsCard title="Savings balance" thrift={user.balance} special={user.specialBalance}
        monthlyThrift={monthlyThrift} monthlySpecial={monthlySpecial} hidden={!showAmounts}
        control={
          <button className="member-privacy" type="button" aria-label={showAmounts ? 'Hide amounts' : 'Show amounts'}
            onClick={() => setShowAmounts(value => !value)}>
            {showAmounts ? <Eye size={20} /> : <EyeOff size={20} />}
          </button>
        } />
      <section className="member-section">
        <div className="admin-panel-heading">
          <h2>Monthly ledger</h2>
          <div className="member-actions">
            {deductions.length > 1 && <Link href={history + (isPrivileged ? '&' : '?') +
              'period=' + deductions[0].period + '&compare=' + deductions[1].period}>Compare months</Link>}
            <Link className="admin-inline-link" href={history}>View transactions <ChevronRight size={16} /></Link>
          </div>
        </div>
        <MemberLedger entries={deductions} money={money} pageSize={4} />
      </section>
      <nav className="member-actions member-shortcuts" aria-label="Member requests">
        {memberActions.map(action => <Link key={action.path} href={personal(action.path)}>{action.label}</Link>)}
      </nav>
      {hasRepayments && <section className="member-section">
        <h2>Repayments</h2>
        <div className="member-columns">
          <Repayment title="Loan" href={personal('/my-loans')} principal={loanSummary.approvedAmount}
            fees={loanSummary.charges} paid={loanSummary.paidAmount} outstanding={loanSummary.outstandingAmount}
            money={money} />
          <Repayment title="Commodity" href={personal('/commodity')} principal={commoditySummary.commodityCollected}
            paid={commoditySummary.commodityPaid} outstanding={commoditySummary.commodityOutstanding} money={money} />
        </div>
      </section>}
      {!!requests.length && <section className="member-section">
        <h2>Recent requests</h2>
        {requests.slice(0, 4).map(request => (
          <Link href={request.href} key={request.id} className="admin-review-row">
            <span className="admin-review-identity">
              <strong>{showAmounts && request.detail || request.type}</strong>
              <small>{formatDate(request.date)}</small>
            </span>
            <span className="admin-review-amount">
              {request.amount !== null && <strong>{money(request.amount)}</strong>}
              <small data-status={request.status}>{readable(request.status)}</small>
            </span>
            <ChevronRight size={18} aria-hidden />
          </Link>
        ))}
      </section>}
      {!!recentPayments.length && <section className="member-section">
        <div className="admin-panel-heading">
          <h2>Recent payments</h2>
          <Link href={history + (isPrivileged ? '&' : '?') + 'tab=payments'} className="admin-inline-link">View payments</Link>
        </div>
        {recentPayments.map(payment => (
          <div className="member-payment" key={payment.id}>
            <span>{readable(payment.type)}<small>{formatDate(payment.date)}</small></span>
            <span>{money(payment.amount)}<small>{readable(payment.status)}</small></span>
          </div>
        ))}
      </section>}
    </div>
  )
}
