import assert from 'node:assert/strict'
import test from 'node:test'
import { Prisma, type PrismaClient } from '@prisma/client'

const loan = { id: 'local-loan', userId: 'local-member', amount: new Prisma.Decimal(10000), totalRepayable: new Prisma.Decimal(10500), monthlyPayment: new Prisma.Decimal(1750), interestRate: 5, duration: 6, purpose: 'Test' }
const payment = { id: 'local-payment', userId: 'local-member', date: new Date(), amount: new Prisma.Decimal(1000), type: 'CONTRIBUTION', notes: null }
type State = { loanStatus: string; paymentStatus: string; balance: number; loanBalance: number; entries: number }
let state: State
let failLedger = false

function reset() {
  state = { loanStatus: 'PENDING', paymentStatus: 'PENDING', balance: 50000, loanBalance: 0, entries: 0 }
  failLedger = false
}

// A transactional in-memory fake: these tests never connect to any database.
const tx = {
  $queryRaw: async () => [],
  loan: { findUnique: async () => ({ ...loan, status: state.loanStatus }), updateMany: async ({ where, data }: any) => {
    assert.ok(['PENDING', 'AWAITING_DISBURSEMENT'].includes(where.status))
    if (state.loanStatus !== where.status) return { count: 0 }
    state.loanStatus = data.status
    return { count: 1 }
  } },
  payment: { findUnique: async () => ({ ...payment, status: state.paymentStatus }), updateMany: async ({ where, data }: any) => {
    assert.equal(where.status, 'PENDING')
    if (state.paymentStatus !== where.status) return { count: 0 }
    state.paymentStatus = data.status
    return { count: 1 }
  } },
  user: {
    findUnique: async () => ({ role: 'MEMBER', status: 'ACTIVE', loans: [], createdAt: new Date('2020-01-01'),
      balance: new Prisma.Decimal(state.balance), loanBalance: new Prisma.Decimal(state.loanBalance) }),
    updateMany: async ({ where, data }: any) => {
      if (state.loanBalance !== where.loanBalance) return { count: 0 }
      state.loanBalance = Number(data.loanBalance)
      return { count: 1 }
    },
    update: async ({ data }: any) => { state.balance += Number(data.balance.increment) },
  },
  transaction: {
    create: async () => { if (failLedger) throw new Error('Ledger unavailable'); state.entries += 1 },
    upsert: async () => { if (failLedger) throw new Error('Ledger unavailable'); state.entries += 1 },
  },
}
const client = { $transaction: async (operation: (client: typeof tx) => Promise<unknown>) => {
  const before = { ...state }
  try { return await operation(tx) } catch (error) { state = before; throw error }
} }
;(globalThis as unknown as { prisma: PrismaClient }).prisma = client as unknown as PrismaClient
const decisions = import('../src/lib/review-decisions')

test('only a confirmed transfer creates principal and fee once; approval alone creates no debt', async () => {
  reset()
  const { saveLoanDecision, confirmLoanDisbursement } = await decisions
  assert.equal(await saveLoanDecision(loan, true, 'admin'), true)
  assert.equal(state.loanBalance, 0)
  assert.equal(state.entries, 0)
  assert.equal(state.loanStatus, 'AWAITING_DISBURSEMENT')
  assert.equal(await confirmLoanDisbursement(loan.id, 'admin', 'REF-001'), true)
  assert.equal(await confirmLoanDisbursement(loan.id, 'admin', 'REF-001'), false)
  assert.equal(await saveLoanDecision(loan, true, 'admin'), false)
  assert.equal(await saveLoanDecision(loan, false, 'admin'), false)
  assert.equal(state.loanStatus, 'APPROVED')
  assert.equal(state.loanBalance, 10500)
  assert.equal(state.entries, 1)
})

test('failed loan ledger write preserves approval but rolls back disbursement and debt', async () => {
  reset()
  await (await decisions).saveLoanDecision(loan, true, 'admin')
  failLedger = true
  const before = { ...state }
  await assert.rejects((await decisions).confirmLoanDisbursement(loan.id, 'admin', 'REF-001'), /Ledger unavailable/)
  assert.deepEqual(state, before)
})

test('changed member eligibility leaves the request pending and balances untouched', async () => {
  reset()
  state.loanBalance = 2000
  const before = { ...state }
  await assert.rejects((await decisions).saveLoanDecision(loan, true, 'admin'), /eligibility changed/)
  assert.deepEqual(state, before)
})

test('loan rejection does not create a disbursement or alter member balances', async () => {
  reset()
  await (await decisions).saveLoanDecision(loan, false, 'admin')
  assert.equal(state.loanStatus, 'REJECTED')
  assert.equal(state.loanBalance, 0)
  assert.equal(state.entries, 0)
})

test('payment approval credits a member only once', async () => {
  reset()
  const { savePaymentDecision } = await decisions
  assert.equal(await savePaymentDecision(payment, true, 'admin'), true)
  assert.equal(await savePaymentDecision(payment, true, 'admin'), false)
  assert.equal(await savePaymentDecision(payment, false, 'admin'), false)
  assert.equal(state.paymentStatus, 'APPROVED')
  assert.equal(state.balance, 51000)
  assert.equal(state.entries, 1)
})

test('failed payment ledger write rolls back payment status and member credit', async () => {
  reset()
  failLedger = true
  const before = { ...state }
  await assert.rejects((await decisions).savePaymentDecision(payment, true, 'admin'))
  assert.deepEqual(state, before)
})
