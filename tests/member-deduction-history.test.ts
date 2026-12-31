import assert from 'node:assert/strict'
import test from 'node:test'
import type { PrismaClient } from '@prisma/client'

let vouchers: Array<{ effectiveStartDate: Date; notes: null }> = []
let payment: { date: Date } | null = null
let rows: Array<{ period: string; row: Record<string, unknown> }> = []
const client = {
  user: { findUnique: async () => ({ vouchers }) },
  payment: { findFirst: async () => payment },
  payrollLine: { findFirst: async () => null },
  $queryRaw: async () => rows,
}
;(globalThis as unknown as { prisma: PrismaClient }).prisma = client as unknown as PrismaClient
const history = import('../src/lib/member-deduction-history')

test('confirmed first deduction is separate from an earlier registration month', async () => {
  const { getMemberFirstDeduction } = await history
  vouchers = [{ effectiveStartDate: new Date('2026-10-01T00:00:00Z'), notes: null }]
  assert.deepEqual(await getMemberFirstDeduction('test-member', '018484'), {
    period: '2026-10', confirmedStart: true,
  })
})

test('first deduction uses the earliest positive ledger or approved contribution', async () => {
  const { getMemberFirstDeduction } = await history
  vouchers = []
  payment = { date: new Date('2026-04-01T00:00:00Z') }
  rows = [
    { period: '2026-01', row: { 'Monthly Saving': 0, Total: 0 } },
    { period: '2026-02', row: { 'Special Saving': '₦10,000' } },
  ]
  assert.deepEqual(await getMemberFirstDeduction('test-member', '016958'), {
    period: '2026-02', confirmedStart: false,
  })
  payment = { date: new Date('2025-12-01T00:00:00Z') }
  assert.equal((await getMemberFirstDeduction('test-member', '016958')).period, '2025-12')
})

test('missing deduction history is not inferred from registration', async () => {
  const { getMemberFirstDeduction, formatMembershipMonth } = await history
  vouchers = []
  payment = null
  rows = []
  assert.deepEqual(await getMemberFirstDeduction('test-member', null), {
    period: null, confirmedStart: false,
  })
  assert.equal(formatMembershipMonth(null), 'Not recorded')
  assert.equal(formatMembershipMonth('2026-13'), 'Not recorded')
  assert.equal(formatMembershipMonth('2026-10'), 'October 2026')
})
