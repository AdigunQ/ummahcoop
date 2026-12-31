import assert from 'node:assert/strict'
import test from 'node:test'
import type { PrismaClient } from '@prisma/client'

function emptyMember() {
  return { staffId: '009709', loanPrincipal: 0, commodityPrincipal: 0, loanBalance: 0,
    vouchers: [], loans: [], payments: [], transactions: [], payrollLines: [], commodityRequests: [], commodityRepayments: [] }
}

const prisma = {
  $queryRaw: async (): Promise<unknown[]> => [],
  user: { findUniqueOrThrow: async () => emptyMember() },
}
;(globalThis as unknown as { prisma: PrismaClient }).prisma = prisma as unknown as PrismaClient
const finance = import('../src/lib/member-finance')

test('an empty but successfully loaded account may report zero balances', async () => {
  const { getMemberFinanceSummary } = await finance
  const summary = await getMemberFinanceSummary('fictional-member', '009709')
  assert.equal(summary.loanOutstanding, 0)
  assert.equal(summary.commodityOutstanding, 0)
  assert.equal(summary.ledgerPeriod, null)
})

for (const source of ['ledger', 'member', 'loanPrincipal', 'loans', 'payments', 'commodityRequests', 'commodityRepayments']) {
  test('failed ' + source + ' reads never turn into a successful zero balance', async t => {
    const fail = (): never => { throw new Error('Private connection details') }
    t.mock.method(console, 'error', () => {})
    if (source === 'ledger') t.mock.method(prisma, '$queryRaw', fail)
    else t.mock.method(prisma.user, 'findUniqueOrThrow', async () =>
      source === 'member' ? fail() : Object.defineProperty(emptyMember(), source, { get: fail }))
    const { getMemberFinanceSummary } = await finance
    await assert.rejects(getMemberFinanceSummary('fictional-member', '009709'), {
      message: 'Member financial records are temporarily unavailable.',
    })
  })
}

test('monthly deductions retain their original amounts without subtracting the membership fee', async t => {
  t.mock.method(prisma, '$queryRaw', async () => [
    { period: '2026-06', row: { 'Staff ID': '009709', Loan: 10000, Commodity: 5000, 'Monthly Fee': 100 } },
    { period: '2026-07', row: { 'Employee No.': '009709', Loan: '20,000', Commodity: '15,000', 'Monthly Fee': 100 } },
  ])
  const { getMemberFinanceSummary } = await finance
  const result = await getMemberFinanceSummary('fictional-member', '009709')
  assert.equal(result.loanPaid, 30000)
  assert.equal(result.commodityPaid, 20000)
  assert.equal(result.loanRepaymentStartPeriod, '2026-06')
  assert.equal(result.commodityRepaymentStartPeriod, '2026-06')
})
