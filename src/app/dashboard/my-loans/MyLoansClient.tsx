'use client'

import { useState } from 'react'
import Link from 'next/link'
import { formatCurrency } from '@/lib/utils'
import { AdminHeading } from '@/components/admin/admin-ui'
import { StatementDownload } from '@/components/member/statement-download'
import { Amount, BalanceStrip, DetailRows, Drawer, readable, RepaymentHistory, RequestList, shortDate } from '@/components/member/account-ui'

export type LoanRecord = {
  id: string
  amount: number
  purpose: string
  duration: number
  interestRate: number
  monthlyPayment: number | null
  totalRepayable: number | null
  balance: number
  status: string
  approvedAt: string | null
  createdAt: string
  disbursementBankName: string | null
  disbursementAccountNumber: string | null
  disbursementAccountName: string | null
  repayments: { id: string; amount: number; date: string }[]
}

export default function MyLoansClient({
  loans,
  totals,
}: {
  loans: LoanRecord[]
  totals: { collected: number; charges?: number; paid: number; outstanding: number; period: string | null }
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = loans.find(loan => loan.id === selectedId)
  const disbursed = selected && ['APPROVED', 'COMPLETED'].includes(selected.status)
  const hasRepayments = !!(totals.collected || totals.paid || totals.outstanding)
  return (
    <div className="admin-page member-page">
      <AdminHeading title="My loans" actions={<>
        <StatementDownload>Download statement</StatementDownload>
        <Link className="btn-primary" href="/dashboard/apply-loan?view=member">Apply for loan</Link>
      </>} />
      <BalanceStrip {...totals} label="Loan received" />
      {hasRepayments && <Link className="admin-inline-link" href="/dashboard/history?view=member">View monthly deductions</Link>}
      <RequestList title="Loan requests" onOpen={setSelectedId}
        empty={hasRepayments ? undefined : 'Your loan applications and repayments will appear here.'}
        rows={loans.map(loan => ({
          id: loan.id, title: loan.purpose, status: loan.status, date: loan.createdAt,
          amount: <Amount value={loan.amount} />,
          detail: loan.duration + (loan.duration === 1 ? ' month' : ' months') +
            (loan.monthlyPayment != null ? ' at ' + formatCurrency(loan.monthlyPayment) + ' per month' : ''),
        }))} />
      <Drawer
        open={!!selected}
        onClose={() => setSelectedId(null)}
        title="Loan details"
        subtitle={selected ? `Requested ${shortDate(selected.createdAt)}` : undefined}
      >
        {selected && (
          <>
            <p>{readable(selected.status)}</p>
            <div className="account-detail-amount">
              <span>
                {!disbursed
                  ? 'Amount requested'
                  : 'Loan amount'}
              </span>
              <strong>
                <Amount value={selected.amount} />
              </strong>
              <p>{selected.purpose}</p>
            </div>
            <DetailRows
              rows={[
                { label: 'Repayment term', value: `${selected.duration} ${selected.duration === 1 ? 'month' : 'months'}` },
                {
                  label: 'Monthly repayment',
                  value:
                    selected.monthlyPayment != null ? (
                      <Amount value={selected.monthlyPayment} />
                    ) : (
                      'Not set'
                    ),
                },
                { label: 'Admin fee', value: `${selected.interestRate}%` },
                {
                  label: 'Total repayable',
                  value:
                    selected.totalRepayable != null ? (
                      <Amount value={selected.totalRepayable} />
                    ) : (
                      'Not set'
                    ),
                },
                ...(disbursed && selected.totalRepayable != null ? [{
                  label: 'Repaid',
                  value: <Amount value={Math.max(0, Math.round(selected.totalRepayable * 100) - Math.round(selected.balance * 100)) / 100} />,
                }] : []),
                ...(disbursed ? [{ label: 'Outstanding', value: <Amount value={selected.balance} /> }] : []),
                ...(selected.approvedAt
                  ? [{ label: 'Approved on', value: shortDate(selected.approvedAt) }]
                  : []),
              ]}
            />
            {selected.disbursementBankName && (
              <section className="account-detail-section">
                <h3>Payout account</h3>
                <DetailRows
                  rows={[
                    { label: 'Bank', value: selected.disbursementBankName },
                    { label: 'Account number', value: selected.disbursementAccountNumber },
                    { label: 'Account name', value: selected.disbursementAccountName },
                  ]}
                />
              </section>
            )}
            <RepaymentHistory payments={selected.repayments} />
            {selected.status === 'AWAITING_DISBURSEMENT' && (
              <p className="account-inset">Approved. Repayments start only after the transfer is confirmed.</p>
            )}
            {selected.status === 'PENDING' && (
              <p className="account-inset">
                Your application is with your admin for review. No repayment schedule is active yet.
              </p>
            )}
          </>
        )}
      </Drawer>
    </div>
  )
}
