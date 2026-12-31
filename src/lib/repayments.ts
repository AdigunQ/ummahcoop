import { Prisma } from '@prisma/client'
import { money } from './money'

type RepaymentInput = {
  userId: string
  amount: Prisma.Decimal.Value
  date: Date
  payrollLineId?: string
}

export async function repayLoan(tx: Prisma.TransactionClient, input: RepaymentInput & {
  loanId?: string; paymentId?: string
}) {
  const amount = money(input.amount)
  const loans = await tx.loan.findMany({
    where: { userId: input.userId, id: input.loanId, status: 'APPROVED', balance: { gt: 0 } },
    select: { id: true, balance: true, disbursedAt: true }, take: 2,
  })
  const loan = loans[0]
  if (loans.length !== 1 || amount.lte(0) || amount.gt(loan.balance) ||
      (loan.disbursedAt && input.date < loan.disbursedAt)) {
    throw new Error('Match the repayment to one funded loan and check the outstanding amount.')
  }
  const remaining = loan.balance.minus(amount)
  const result = await tx.loan.updateMany({
    where: { id: loan.id, status: 'APPROVED', balance: loan.balance },
    data: { balance: remaining, status: remaining.isZero() ? 'COMPLETED' : 'APPROVED' },
  })
  const member = await tx.user.updateMany({
    where: { id: input.userId, loanBalance: { gte: amount } },
    data: { loanBalance: { decrement: amount } },
  })
  if (result.count !== 1 || member.count !== 1) throw new Error('Loan balance changed. Review before posting.')
  await tx.repayment.create({ data: { loanId: loan.id, amount, date: input.date,
    paymentId: input.paymentId, payrollLineId: input.payrollLineId } })
}

export async function repayCommodity(tx: Prisma.TransactionClient, input: RepaymentInput & {
  commodityRequestId: string; notes?: string
}) {
  const amount = money(input.amount)
  // Direct receipts and the payroll run share the same lock on the facility.
  await tx.$queryRaw`SELECT id FROM commodity_requests WHERE id = ${input.commodityRequestId} FOR UPDATE`
  const request = await tx.commodityRequest.findFirst({
    where: { id: input.commodityRequestId, userId: input.userId, status: 'APPROVED' },
    select: { adminQuotedPrice: true, reviewedAt: true, repayments: { select: { amount: true } } },
  })
  const unpaid = request?.adminQuotedPrice && request.repayments.reduce((n, p) => n.minus(p.amount), request.adminQuotedPrice)
  if (!unpaid || amount.lte(0) || amount.gt(unpaid) || (request?.reviewedAt && input.date < request.reviewedAt)) {
    throw new Error('Check the approved price, repayment date and remaining commodity balance.')
  }
  return tx.commodityRepayment.create({ data: { ...input, amount } })
}
