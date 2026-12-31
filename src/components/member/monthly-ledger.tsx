'use client'

import { AdminDataTable } from '@/components/admin/admin-data-table'
import { difference, signed, ledgerFees } from '@/components/admin/monthly-ledger'
import { SmartSelect } from '@/components/ui/smart-select'
import type { getMemberRecords } from '@/lib/member-statement'
import { formatCurrency } from '@/lib/utils'
import { monthLabel } from './account-ui'

export type Deductions = Awaited<ReturnType<typeof getMemberRecords>>['deductions']
type Entry = Deductions[number]

const labels = {
  thriftSavings: 'Thrift savings',
  specialSavings: 'Special savings',
  loan: 'Loan repayment',
  commodity: 'Commodity repayment',
  charges: 'Monthly fee',
  newMemberFee: 'Form fee',
  managementFee: 'Management fee',
} as const
const parts = Object.keys(labels) as (keyof typeof labels)[]
const fees = (row: Entry) => ledgerFees({ ...row, monthlyCharges: row.charges })

export function MemberLedger({ entries, money = formatCurrency, pageSize = 12 }: {
  entries: Deductions
  money?: (value: number) => string
  pageSize?: number
}) {
  if (!entries.length) return <p className="admin-empty">Your first recorded deduction will appear here.</p>
  return (
    <AdminDataTable
      title="Monthly deductions"
      searchable={false}
      pageSize={pageSize}
      columns={['Month', 'Savings', 'Loan', 'Commodity', 'Fees', 'Total']}
      numeric={[1, 2, 3, 4, 5]}
      compact={[2, 3, 4]}
      rows={entries.map(row => ({
        key: row.period,
        searchText: '',
        cells: [
          <strong key="month">{monthLabel(row.period)}</strong>, money(row.savings), money(row.loan),
          money(row.commodity), money(fees(row)), <strong key="total" className="member-total">{money(row.total)}</strong>,
        ],
        details: (
          <dl className="admin-facts">
            {parts.filter(key => key === 'thriftSavings' || key === 'specialSavings' || row[key]).map(key => (
              <div key={key} className={key === 'loan' || key === 'commodity' ? 'member-compact' : undefined}>
                <dt>{labels[key]}</dt><dd>{money(row[key])}</dd>
              </div>
            ))}
          </dl>
        ),
      }))}
    />
  )
}

// Only compare two recorded months. Missing months are not zero payments.
export function recordedPair(entries: Deductions, compare: string, period: string) {
  if (entries.length < 2) return null
  const later = entries.find((row, index) => index < entries.length - 1 && row.period === period) ?? entries[0]
  const earlier = entries.find(row => row.period === compare && row.period < later.period)
    ?? entries.find(row => row.period < later.period)
  return earlier ? { earlier, later } : null
}

export function MemberComparison({ entries, pair, onChange }: {
  entries: Deductions
  pair: NonNullable<ReturnType<typeof recordedPair>>
  onChange: (params: Record<string, string>) => void
}) {
  const { earlier, later } = pair
  const amountChange = difference(earlier.total, later.total)
  const options = entries.map(row => ({ value: row.period, label: monthLabel(row.period) }))
  return (
    <section aria-label="Compare deductions">
      <div className="admin-table-toolbar member-dates">
        <SmartSelect label="Earlier month" value={earlier.period} className="ledger-month"
          options={options.filter(option => option.value < later.period)}
          onChange={compare => onChange({ compare, period: later.period })} />
        <SmartSelect label="Later month" value={later.period} className="ledger-month"
          options={options.filter(option => option.value > earlier.period)}
          onChange={period => onChange({ compare: earlier.period, period })} />
      </div>
      <dl className="ledger-summary">
        <div><dt>{monthLabel(earlier.period)}</dt><dd>{formatCurrency(earlier.total)}</dd></div>
        <div><dt>{monthLabel(later.period)}</dt><dd>{formatCurrency(later.total)}</dd></div>
        <div><dt>Net change</dt><dd>{signed(amountChange)}</dd></div>
      </dl>
      <div className="admin-table-scroll">
        <table className="admin-table ledger-summary-table ledger-comparison">
          <thead><tr>
            <th scope="col">Deduction</th>
            <th scope="col">{monthLabel(earlier.period)}</th>
            <th scope="col">{monthLabel(later.period)}</th>
            <th scope="col" className="ledger-delta">Change</th>
          </tr></thead>
          <tbody>
            {parts.filter(key => earlier[key] || later[key]).map(key => {
              const change = difference(earlier[key], later[key])
              return (
                <tr key={key} className="ledger-component" data-change={!!change}>
                  <th scope="row">{labels[key]}{change !== 0 && <small className="admin-narrow">{signed(change)}</small>}</th>
                  <td>{formatCurrency(earlier[key])}</td>
                  <td>{formatCurrency(later[key])}</td>
                  <td className="ledger-delta">{signed(change)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
