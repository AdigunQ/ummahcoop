import { moneyView } from '@/lib/money'
import { getServerSession } from 'next-auth/next'
import { redirect } from 'next/navigation'
import { differenceInMonths } from 'date-fns'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { LOAN_REQUEST_POLICY, getLoanLimit } from '@/lib/loan-request'
import { getMemberFinanceSummary } from '@/lib/member-finance'
import { LoanRequestForm } from './LoanRequestForm'

export default async function ApplyLoanPage() {
  const session = await getServerSession(authOptions)

  if (!session?.user?.email || session.user.role !== 'MEMBER' || !session.user.id) {
    redirect('/login')
  }

  const member = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      staffId: true,
      bankName: true,
      bankAccountName: true,
      bankAccountNumber: true,
      createdAt: true,
      status: true,
      balance: true,
      loanBalance: true,
      loans: {
        where: { status: { in: ['PENDING', 'AWAITING_DISBURSEMENT', 'APPROVED', 'REJECTED', 'COMPLETED'] } },
        orderBy: { createdAt: 'desc' },
        take: 6,
        select: {
          status: true,
        },
      },
    },
  }).then(moneyView)

  if (!member) {
    redirect('/login')
  }

  const financeSummary = await getMemberFinanceSummary(member.id, member.staffId)
  const monthsServed = Math.max(0, differenceInMonths(new Date(), member.createdAt))
  const loanEligibility = getLoanLimit(member.balance)
  const hasBankDetails = Boolean(member.bankName && member.bankAccountName && member.bankAccountNumber)
  const canSubmit =
    member.status === 'ACTIVE' &&
    monthsServed >= LOAN_REQUEST_POLICY.minTenureMonths &&
    member.loanBalance <= 0 &&
    financeSummary.loanOutstanding <= 0 &&
    member.loans.filter((loan) => ['PENDING', 'AWAITING_DISBURSEMENT'].includes(loan.status)).length === 0

  return (
    <LoanRequestForm
      member={{
        staffId: member.staffId,
        bankName: member.bankName,
        bankAccountName: member.bankAccountName,
        bankAccountNumber: member.bankAccountNumber,
        balance: member.balance,
        status: member.status,
      }}
      recentLoans={member.loans}
      loanEligibility={loanEligibility}
      monthsServed={monthsServed}
      canSubmit={canSubmit}
      hasBankDetails={hasBankDetails}
    />
  )
}
