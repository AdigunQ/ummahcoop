import { formatCurrency } from '@/lib/utils'

export function ledgerStatus(period: string, current: string, posted: boolean, hasWorkbook: boolean) {
  if (posted) return 'Posted'
  if (period > current) return 'Scheduled'
  return period < current && hasWorkbook ? 'Saved' : 'Projected'
}

export function ledgerFees(row: { monthlyCharges: number; newMemberFee: number; managementFee?: number }) {
  return (kobo(row.monthlyCharges) + kobo(row.newMemberFee) + kobo(row.managementFee ?? 0)) / 100
}

export const components = {
  thrift: 'Thrift savings', special: 'Special savings', loan: 'Loan repayment',
  commodity: 'Commodity repayment', monthlyFee: 'Monthly fee', formFee: 'Form fee',
  managementFee: 'Management fee',
} as const

export type ComponentKey = keyof typeof components
export type Amounts = Record<ComponentKey | 'total', number>
export type LedgerRow = {
  key: string
  staffId: string
  name: string
  memberType: 'NEW' | 'OLD'
  amounts: Amounts
  cells: string[]
  profileId?: string
}

export type Comparison = {
  key: string
  before?: LedgerRow
  after?: LedgerRow
  changed: boolean
  ambiguous: boolean
}

export const fields = Object.keys(components) as ComponentKey[]
export const kobo = (amount: number) => Math.round(amount * 100)
export const difference = (before = 0, after = 0) => (kobo(after) - kobo(before)) / 100

export function signed(amount: number) {
  if (!amount) return 'No change'
  return (amount > 0 ? '+' : '-') + formatCurrency(Math.abs(amount))
}

export function sum(rows: LedgerRow[], ...keys: (keyof Amounts)[]) {
  return rows.reduce((n, row) => keys.reduce((total, key) => total + kobo(row.amounts[key]), n), 0) / 100
}

export function breakdownDiffers(row: LedgerRow) {
  return kobo(row.amounts.total) !== fields.reduce((n, field) => n + kobo(row.amounts[field]), 0)
}

function index(rows: LedgerRow[]) {
  const map = new Map<string, LedgerRow | null>()
  for (const row of rows) {
    const key = identifier(row)
    map.set(key, !key || map.has(key) ? null : row)
  }
  return map
}

const identifier = (row: LedgerRow) => {
  const id = row.staffId.replace(/\s/g, '').toUpperCase()
  return id === '-' || id === 'N/A' ? '' : id
}

// Preserve every row, including stopped deductions. Never pair ambiguous IDs by name or order.
export function compareRows(previous: LedgerRow[], current: LedgerRow[]): Comparison[] {
  const left = index(previous)
  const right = index(current)
  const result = current.map((after): Comparison => {
    const id = identifier(after)
    const ambiguous = left.get(id) === null || right.get(id) === null
    const before = ambiguous ? undefined : left.get(id) ?? undefined
    const changed = !before || !!difference(before.amounts.total, after.amounts.total) ||
      fields.some(field => !!difference(before.amounts[field], after.amounts[field]))
    return { key: after.key, after, before, changed, ambiguous }
  })
  for (const before of previous) {
    const id = identifier(before)
    const ambiguous = left.get(id) === null || right.get(id) === null
    if (!right.has(id) || ambiguous) result.push({ key: before.key, before, changed: true, ambiguous })
  }
  return result
}

export function matches(row: LedgerRow | undefined, search: string, group: string) {
  if (!row) return false
  const { amounts } = row
  if (group === 'new' && row.memberType !== 'NEW') return false
  if (group === 'loan' && !amounts.loan) return false
  if (group === 'commodity' && !amounts.commodity) return false
  return (row.name + ' ' + row.staffId).toLowerCase().includes(search.trim().toLowerCase())
}
