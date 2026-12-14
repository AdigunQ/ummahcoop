import assert from 'node:assert/strict'
import test from 'node:test'
import { indexImportedThrift, reconcileThrift } from '../src/lib/savings-reconciliation'

const member = {
  staffId: '000123', createdAt: new Date('2026-04-01'), balance: 100900,
  payments: [], vouchers: [], payrollLines: [],
}
const imports = indexImportedThrift([19900, 21000, 20000, 20000, 20000].map((amount, i) => ({
  period: '2026-0' + (4 + i),
  rows: [{ 'Employee No.': member.staffId, 'Monthly Saving': amount, 'Special Saving': 4000,
    'Monthly Fee': 100, 'Form Fee': 1000, Loan: 5000, Total: 40000 }],
}))).get(member.staffId)!

test('monthly records exclude other deductions and expose gaps even when the balance matches', () => {
  const report = reconcileThrift(member, imports, '2026-11')
  assert.equal(report.recorded, 100900)
  assert.equal(report.difference, 0)
  assert.deepEqual(report.gaps, ['2026-09', '2026-10', '2026-11'])
})

test('an explicit later start and credited payments do not produce false missing months', () => {
  const report = reconcileThrift({ ...member,
    vouchers: [{ effectiveStartDate: new Date('2026-10-01') }],
    payments: [{ date: new Date('2026-10-01'), amount: 15000 }],
    payrollLines: [{ cycle: { period: '2026-11' }, actualAmount: 15000 }],
  }, [], '2026-11')
  assert.deepEqual(report.gaps, [])
  assert.equal(report.recorded, 30000)
})

test('ambiguous or overlapping sources require review instead of adding twice', () => {
  const report = reconcileThrift({ ...member, payments: [{ date: new Date('2026-06-02'), amount: 20000 }] }, imports, '2026-08')
  assert.equal(report.recorded, null)
  assert.deepEqual(report.conflicts, ['2026-06'])
})

test('separate thrift, special and loan excess transactions are allocated by period, not posting date', () => {
  const credit = (reference: string, amount: number, type = 'CONTRIBUTION') => ({ reference, amount, type })
  const transactions = [
    credit('missing-member:000123:2026-09:thrift', 20000),
    credit('missing-member:000123:2026-09:special', 15000, 'SAVINGS'),
    credit('payroll-reconciliation:000123:2026-10:excess-savings', 10000, 'SAVINGS'),
    credit('payroll-reconciliation:000123:2026-10:regular-savings', 20000),
    credit('thrift-reconciliation:2026-11:user1', 20000),
    credit('unrelated-payment-mirror', 20000),
  ]
  const report = reconcileThrift({ ...member, transactions }, [], '2026-11')
  assert.equal(report.recorded, 70000)
  assert.deepEqual(report.gaps, [])
  assert.equal(report.byMonth.get('2026-10')?.[0].amount, 30000)
  assert.equal(reconcileThrift({ ...member, transactions: [...transactions, transactions[0]] }, [], '2026-11').recorded, null)
})
