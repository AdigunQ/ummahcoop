'use client'

import { paginationState } from '@/components/ui/pagination-state'
import { AdminHeading } from '@/components/admin/admin-ui'
import { AdminDataTable } from '@/components/admin/admin-data-table'
import { ListSearch, useListFilters } from '@/components/admin/list-controls'
import { MemberComparison, MemberLedger, recordedPair, type Deductions } from '@/components/member/monthly-ledger'
import { StatementDownload } from '@/components/member/statement-download'
import { Amount, FilterTabs, Pagination, readable, shortDate, monthLabel } from '@/components/member/account-ui'
import { SmartSelect } from '@/components/ui/smart-select'

export type TransactionRecord = {
  id: string
  type: string
  amount: number
  status: string
  reference: string | null
  description: string | null
  date: string
  createdAt: string
  reviewedAt: string | null
}

const tabs = [
  { value: 'monthly', label: 'Monthly ledger' },
  { value: 'ledger', label: 'Account activity' },
  { value: 'payments', label: 'Payments' },
]

const monthFormatter = new Intl.DateTimeFormat('en-CA', {
  month: '2-digit', year: 'numeric', timeZone: 'Africa/Lagos',
})

function localMonth(date: string) {
  const parts = monthFormatter.formatToParts(new Date(date))
  return parts.find(p => p.type === 'year')!.value + '-' + parts.find(p => p.type === 'month')!.value
}

export default function TransactionsClient({ ledger, payments, deductions, counts }: {
  ledger: TransactionRecord[]
  payments: TransactionRecord[]
  deductions: Deductions
  counts: { ledger: number; payments: number }
}) {
  const { get, update } = useListFilters()
  const tab = tabs.find(item => item.value === get('tab'))?.value ?? 'monthly'
  const pair = recordedPair(deductions, get('compare'), get('period'))
  const comparing = !!get('compare') && !!pair
  const clear = { page: '', q: '', status: '', type: '', month: '', period: '', compare: '' }
  return (
    <div className="admin-page member-page">
      <AdminHeading title="Transactions"
        actions={<StatementDownload className="btn-primary">Download statement</StatementDownload>} />
      <section>
        <FilterTabs label="Record source" options={tabs} value={tab}
          onChange={value => update({ ...clear, tab: value === 'monthly' ? '' : value })} />
        {tab === 'monthly' ? (
          <>
            {pair && <div className="admin-panel-heading">
              <h2>{comparing ? 'Compare months' : 'Monthly deductions'}</h2>
              <button type="button" className="btn-ghost"
                onClick={() => update(comparing ? { compare: '', period: '' }
                  : { compare: pair.earlier.period, period: pair.later.period })}>
                {comparing ? 'Back to ledger' : 'Compare months'}
              </button>
            </div>}
            {comparing && pair
              ? <MemberComparison entries={deductions} pair={pair} onChange={update} />
              : <MemberLedger entries={deductions} />}
          </>
        ) : (
          <Records key={tab} records={tab === 'ledger' ? ledger : payments}
            count={tab === 'ledger' ? counts.ledger : counts.payments} payments={tab === 'payments'} />
        )}
      </section>
    </div>
  )
}

function Records({ records, count, payments }: { records: TransactionRecord[]; count: number; payments: boolean }) {
  const { get, update } = useListFilters()
  const query = get('q')
  const rows = records.map(record => ({ ...record, month: localMonth(record.date) }))
  const keys = ['type', 'status', 'month'] as const
  const filters = keys.map(key => {
    const values = Array.from(new Set(rows.map(record => record[key]))).sort()
    if (key === 'month') values.reverse()
    return { key, values, selected: values.includes(get(key)) ? get(key) : '' }
  })
  const visible = rows.filter(row => filters.every(({ key, selected }) => !selected || selected === row[key])
    && [readable(row.type), row.reference, row.description].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const page = paginationState(Number.parseInt(get('page'), 10) || 1, visible.length, 12)
  if (!count) return <p className="admin-empty">{payments
    ? 'Payment submissions and their approval status will appear here.'
    : 'Account activity will appear here when recorded.'}</p>
  return <>
    <div className="admin-table-toolbar member-filters">
      <ListSearch label="Search description or reference" value={query} onChange={q => update({ q, page: '' })} />
      {filters.filter(filter => filter.values.length > 1).map(({ key, values, selected }) => (
        <SmartSelect key={key} label={'Transaction ' + key} className="admin-filter-select"
          searchable={values.length > 7} value={selected || 'all'}
          options={[
            { value: 'all', label: key === 'status' ? 'All statuses' : 'All ' + key + 's' },
            ...values.map(value => ({ value, label: key === 'month' ? monthLabel(value) : readable(value) })),
          ]} onChange={value => update({ page: '', [key]: value === 'all' ? '' : value })} />
      ))}
      {(query || filters.some(filter => filter.selected)) && (
        <button className="admin-inline-link" type="button" onClick={() => update({ page: '', q: '', type: '', status: '', month: '' })}>
          Clear filters
        </button>
      )}
    </div>
    {count > records.length && <p className="admin-form-note">Showing the latest {records.length} of {count} records.</p>}
    <AdminDataTable key={JSON.stringify([page.page, query, ...filters.map(filter => filter.selected)])}
      searchable={false} title={payments ? 'Payments' : 'Account activity'}
      columns={['Transaction', 'Date', 'Status', 'Amount']} compact={[1, 2]} numeric={[3]}
      rows={visible.slice(page.start, page.end).map(record => ({
        key: record.id,
        searchText: '',
        cells: [
          <span className="member-record" key="name">
            <strong>{readable(record.type)}</strong>
            <small className="admin-narrow">{shortDate(record.date)}</small>
            <small className="admin-narrow">{readable(record.status)}</small>
          </span>,
          shortDate(record.date), readable(record.status), <Amount key="value" value={record.amount} />,
        ],
        details: <dl className="admin-facts">
          {record.description && <div><dt>Description</dt><dd>{record.description}</dd></div>}
          {record.reference && <div><dt>Reference</dt><dd>{record.reference}</dd></div>}
          <div><dt>Recorded</dt><dd>{shortDate(record.createdAt)}</dd></div>
          {payments && <div><dt>Reviewed</dt><dd>{record.reviewedAt ? shortDate(record.reviewedAt) : 'Not reviewed'}</dd></div>}
        </dl>,
      }))} />
    {page.pages > 1 && <Pagination page={page.page} total={visible.length} size={12}
      onChange={n => update({ page: n > 1 ? String(n) : '' })} />}
  </>
}
