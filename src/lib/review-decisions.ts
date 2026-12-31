import type { Loan, Payment, Prisma } from '@prisma/client'
import { prisma } from './prisma'
import { LOAN_REQUEST_POLICY, hasLoanTenureElapsed } from './loan-request'
import { loanTerms, money } from './money'
import { repayLoan } from './repayments'
import { lockContributionPeriod } from './contribution-period-lock'
import { savingsPeriod } from './savings-change-policy'
import { MEMBER_FORM_FEE } from './member-fees'
import { importedMemberRows } from './member-deduction-history'

async function requireEligible(tx: Prisma.TransactionClient, loan: Loan, reviewerId: string) {
  const member = await tx.user.findUnique({
    where: { id: loan.userId },
    select: { role: true, status: true, createdAt: true, balance: true, loanBalance: true,
      loans: { where: { id: { not: loan.id }, status: { in: ['APPROVED', 'AWAITING_DISBURSEMENT'] } }, take: 1, select: { id: true } } },
  })
  if (!member || reviewerId === loan.userId || member.status !== 'ACTIVE' || member.role !== 'MEMBER' ||
      !hasLoanTenureElapsed(member.createdAt) || member.loanBalance.gt(0) || member.loans.length ||
      loan.amount.gt(member.balance.mul(LOAN_REQUEST_POLICY.maxSavingsMultiplier))) {
    throw new Error('Member eligibility changed. Refresh the request before reviewing again.')
  }
}

export async function saveLoanDecision(input: Pick<Loan, 'id'>, approved: boolean, reviewerId: string) {
  return prisma.$transaction(async tx => {
    const loan = await tx.loan.findUnique({ where: { id: input.id } })
    if (!loan || loan.status !== 'PENDING' || loan.userId === reviewerId) return false
    if (approved) await requireEligible(tx, loan, reviewerId)
    const claimed = await tx.loan.updateMany({
      where: { id: loan.id, status: 'PENDING' },
      data: {
        status: approved ? 'AWAITING_DISBURSEMENT' : 'REJECTED',
        approvedBy: reviewerId, approvedAt: new Date(), balance: 0,
        ...(approved && loanTerms(loan.amount, loan.interestRate, loan.duration)),
        notes: approved ? 'Approved. Waiting for confirmation of the bank transfer.' : 'Loan request declined after review.',
      },
    })
    return claimed.count === 1
  }, { isolationLevel: 'Serializable' })
}

// Legacy APPROVED loans have already been issued. Only a newly approved,
// unfunded request can enter the ledger here. This does not send money.
export async function confirmLoanDisbursement(id: string, reviewerId: string, bankReference: string) {
  const reference = bankReference.trim().toUpperCase()
  if (!/^[A-Z0-9][A-Z0-9.\-_/]{3,99}$/.test(reference)) throw new Error('Enter the bank transfer reference.')
  return prisma.$transaction(async tx => {
    const loan = await tx.loan.findUnique({ where: { id } })
    if (!loan || loan.status !== 'AWAITING_DISBURSEMENT') return false
    await requireEligible(tx, loan, reviewerId)
    const terms = loanTerms(loan.amount, loan.interestRate, loan.duration)
    if (!loan.totalRepayable?.eq(terms.totalRepayable) || !loan.monthlyPayment?.eq(terms.monthlyPayment)) {
      throw new Error('Loan terms changed after approval.')
    }
    const claimed = await tx.loan.updateMany({
      where: { id, status: 'AWAITING_DISBURSEMENT', disbursedAt: null },
      data: { status: 'APPROVED', disbursedAt: new Date(), disbursedBy: reviewerId,
        disbursementReference: reference, balance: terms.totalRepayable, notes: 'Transfer confirmed.' },
    })
    if (!claimed.count) return false
    const member = await tx.user.updateMany({
      where: { id: loan.userId, status: 'ACTIVE', loanBalance: 0 },
      data: { loanBalance: terms.totalRepayable },
    })
    if (!member.count) throw new Error('Member eligibility changed.')
    await tx.transaction.create({ data: {
      userId: loan.userId, type: 'LOAN_DISBURSEMENT', amount: loan.amount,
      status: 'COMPLETED', reference: 'TRX-LOAN-' + loan.id, description: 'Loan disbursed: ' + loan.purpose,
    } })
    return true
  }, { isolationLevel: 'Serializable' })
}

export async function savePaymentDecision(input: Pick<Payment, 'id'>, approved: boolean, reviewerId: string) {
  return prisma.$transaction(async tx => {
    const payment = await tx.payment.findUnique({ where: { id: input.id } })
    if (!payment || payment.status !== 'PENDING' || payment.userId === reviewerId) return false
    if (approved) await lockContributionPeriod(tx, savingsPeriod(payment.date))
    const claimed = await tx.payment.updateMany({
      where: { id: payment.id, status: 'PENDING' },
      data: { status: approved ? 'APPROVED' : 'REJECTED', reviewedAt: new Date(), reviewedBy: reviewerId,
        notes: payment.notes || (approved ? 'Payment verified by admin' : 'Payment rejected after review') },
    })
    if (!claimed.count) return false
    if (approved) {
      const amount = money(payment.amount)
      if (amount.lte(0)) throw new Error('Payment must be positive.')
      if (payment.type === 'CONTRIBUTION' || payment.type === 'SAVINGS') {
        await tx.user.update({ where: { id: payment.userId },
          data: { balance: { increment: amount }, totalContributions: { increment: amount } } })
      } else if (payment.type === 'LOAN_REPAYMENT') {
        await repayLoan(tx, { userId: payment.userId, amount, date: payment.date, paymentId: payment.id })
      } else if (payment.type === 'REGISTRATION') {
        // Serialise separate receipts for this member even if their dates differ.
        const [member] = await tx.$queryRaw<Array<{ staffId: string | null }>>`
          SELECT staff_id AS "staffId" FROM users WHERE id = ${payment.userId} FOR UPDATE
        `
        const previous = await tx.payment.findFirst({ where: { userId: payment.userId, type: 'REGISTRATION',
          status: 'APPROVED', id: { not: payment.id } }, select: { id: true } })
        const fee = await tx.payrollLine.findFirst({ where: { userId: payment.userId, lineType: 'FORM_FEE',
          status: { not: 'EXCLUDED' }, cycle: { status: { not: 'DRAFT' } } }, select: { id: true } })
        const imports = member?.staffId ? await importedMemberRows(member.staffId, tx) : []
        const importedFee = imports.some(({ row }) =>
          Number(String(row['Form Fee'] ?? row['New Member Fee'] ?? 0).replace(/[,₦\s]/g, '')) > 0)
        if (!amount.eq(MEMBER_FORM_FEE) || previous || fee || importedFee) {
          throw new Error('Check the amount and existing registration fee before posting.')
        }
        await tx.payrollLine.updateMany({
          where: { userId: payment.userId, lineType: 'FORM_FEE', status: 'PENDING', cycle: { status: 'DRAFT' } },
          data: { status: 'EXCLUDED', actualAmount: 0, reason: 'Registration fee paid directly.' },
        })
      }
    }
    const status = approved ? 'COMPLETED' : 'FAILED'
    const description = payment.notes || 'Payment verification update'
    await tx.transaction.upsert({
      where: { paymentId: payment.id },
      create: { userId: payment.userId, paymentId: payment.id, amount: payment.amount,
        reference: 'TRX-' + payment.id, type: payment.type, status, description },
      update: { status, description, amount: payment.amount, type: payment.type },
    })
    return true
  })
}
