import assert from 'node:assert/strict'
import test from 'node:test'
import { memberDeductionSummary } from '../src/lib/member-deduction-summary'

test('stopped contributions are not described as awaiting deductions', () => {
  assert.equal(memberDeductionSummary(78, [{ reason: 'CONTRIBUTIONS_STOPPED' }]),
    '78 included in deductions / 1 stopped contributing')
})

test('each exclusion reason has its own count and wording', () => {
  assert.equal(memberDeductionSummary(10, [
    { reason: 'CONTRIBUTIONS_STOPPED' },
    { reason: 'CONTRIBUTIONS_STOPPED' },
    { reason: 'SAVINGS_NOT_SET' },
    { reason: 'NEXT_PERIOD' },
    { reason: 'VOUCHER_DISABLED' },
  ]), '10 included in deductions / 2 stopped contributing / 1 awaiting savings setup / 1 starting in a later month / 1 excluded from vouchers')
})

test('empty exclusions do not add a misleading waiting count', () => {
  assert.equal(memberDeductionSummary(79, []), '79 included in deductions')
})
