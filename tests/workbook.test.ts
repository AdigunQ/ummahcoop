import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeStaffId } from '../src/lib/staff-id'
import { excelSerialToUtcDate, workbookStaffId } from '../src/lib/workbook'

test('only the workbook repairs leading zeros stripped by Excel', () => {
  assert.equal(workbookStaffId(9709), '009709')
  assert.equal(workbookStaffId(' 00 9709 '), '009709')
  assert.equal(workbookStaffId(null), '')
  assert.equal(normalizeStaffId(' 9709 '), '9709')
  assert.equal(normalizeStaffId(' 00 ab-1 '), '00AB-1')
})

test('an Excel serial resolves to the same UTC date regardless of its time fraction', () => {
  assert.equal(excelSerialToUtcDate(46023.5).toISOString(), '2026-01-01T00:00:00.000Z')
})
