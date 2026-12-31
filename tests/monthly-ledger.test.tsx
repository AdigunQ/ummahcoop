import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { LedgerTable } from '../src/components/ui/ledger-table'
import {
  compareRows, difference, matches, sum, breakdownDiffers, type LedgerRow,
} from '../src/components/admin/monthly-ledger'

const make = (staffId: string, thrift: number, special = 0): LedgerRow => ({
  key: staffId, staffId, name: 'Test member', cells: [], memberType: 'OLD',
  amounts: { thrift, special, monthlyFee: 100, formFee: 0, managementFee: 0, loan: 0, commodity: 0,
    total: thrift + special + 100 },
})

test('comparison matches staff IDs across reordered sheets without losing leading zeros', () => {
  const a = make('000 002', 4000)
  const b = make('000001', 20000)
  const pairs = compareRows([a, b], [make('000001', 10000, 10000), make('000002', 4000), make('2', 1000)])
  assert.deepEqual(pairs.map(pair => pair.before), [b, a, undefined])
  assert.deepEqual(pairs.map(pair => pair.changed), [true, false, true])
  assert.ok(matches(b, '000001', 'all'))
  assert.ok(!matches(b, '', 'loan'))
})

test('stopped, new and ambiguous rows stay visible without guessing a match', () => {
  const earlier = [make('123', 3000), make('x', 100), make('X', 400), make('-', 1000)]
  const later = [make('00123', 1000), make('x', 200), make('-', 200)]
  const pairs = compareRows(earlier, later)
  assert.equal(pairs.filter(pair => pair.ambiguous).length, 5)
  assert.equal(pairs.filter(pair => !pair.after && !pair.ambiguous).length, 1)
  assert.equal(sum(pairs.flatMap(pair => pair.before || []), 'total'), sum(earlier, 'total'))
  assert.equal(sum(pairs.flatMap(pair => pair.after || []), 'total'), sum(later, 'total'))
})

test('totals use kobo, include management fees and flag a mismatch without rewriting the recorded total', () => {
  const row = make('0001', 5000.1)
  row.amounts.managementFee = 0.20
  assert.ok(breakdownDiffers(row))
  assert.equal(sum([row], 'total'), 5100.1)
  row.amounts.total = 5100.30
  assert.ok(!breakdownDiffers(row))
  assert.equal(difference(5100.1, row.amounts.total), 0.2)
  assert.equal(difference(5100.3, 5100.1), -0.2)
})

test('the ledger total includes undisplayed rows and comparison includes removed members', () => {
  const rows = Array.from({ length: 25 }, (_, n) => make(String(n), 10000))
  const props = { rows, memberCount: rows.length, period: 'Dec 2026', columns: [] }
  const html = renderToStaticMarkup(<LedgerTable {...props} />)
  assert.match(html, /Show more/)
  assert.match(html, /₦252,500/)
  assert.equal((html.match(/class="openable"/g) || []).length, 20)
  const compare = renderToStaticMarkup(<LedgerTable {...props} rows={[]} previous={{ rows, period: 'Nov 2026' }} />)
  assert.match(compare, /Not listed/)
  assert.match(compare, /-₦252,500/)
})
