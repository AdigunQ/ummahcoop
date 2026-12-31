'use client'

import Link from 'next/link'
import { Fragment, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { formatCurrency as money } from '@/lib/utils'
import { SmartSelect } from '@/components/ui/smart-select'
import { ListSearch, ShowMore, useListFilters } from '@/components/admin/list-controls'
import {
  breakdownDiffers, compareRows, components, difference, fields, matches, signed, sum,
  type Comparison, type LedgerRow,
} from '@/components/admin/monthly-ledger'

const filters = [
  { value: 'all', label: 'All members' },
  { value: 'loan', label: 'With loans' },
  { value: 'commodity', label: 'With commodity' },
  { value: 'new', label: 'New members' },
]
const size = 20

function Breakdown({ member }: { member: LedgerRow }) {
  return (
    <div className="ledger-breakdown">
      <dl>
        {fields.map(field => (
          <div key={field} data-field={field}>
            <dt>{components[field]}</dt><dd>{money(member.amounts[field])}</dd>
          </div>
        ))}
      </dl>
      {breakdownDiffers(member) && <p className="ledger-warning">The recorded total differs from the breakdown.</p>}
      {member.profileId && <Link className="admin-inline-link" href={'/dashboard/directory/' + member.profileId}>
        Open member profile
      </Link>}
    </div>
  )
}

function Totals({ rows }: { rows: LedgerRow[] }) {
  return <>
    <td className="ledger-saving">{money(sum(rows, 'thrift', 'special'))}</td>
    <td className="ledger-extra">{money(sum(rows, 'loan'))}</td>
    <td className="ledger-extra">{money(sum(rows, 'commodity'))}</td>
    <td className="ledger-extra">{money(sum(rows, 'monthlyFee', 'formFee', 'managementFee'))}</td>
    <td className="ledger-amount">{money(sum(rows, 'total'))}</td>
  </>
}

function MemberRow({ member, expanded, toggle, cells, children, note }: {
  member: LedgerRow; expanded: boolean; toggle: () => void; cells: ReactNode; children: ReactNode; note?: string
}) {
  return <>
    <tr className="openable" data-open={expanded} onClick={toggle}>
      <th scope="row">
        <button type="button" aria-expanded={expanded} className="admin-identity">
          <strong>{member.name}</strong><span>{member.staffId}</span>
          {note && <small className="admin-narrow">{note}</small>}
        </button>
      </th>
      {cells}
      <td className="row-cue"><ChevronRight size={18} aria-hidden /></td>
    </tr>
    {expanded && children}
  </>
}

function Changes({ pair }: { pair: Comparison }) {
  const { before, after, ambiguous } = pair
  return (
    <>
      {ambiguous && <tr className="ledger-inline"><td className="ledger-warning" colSpan={5}>
        Check the missing or duplicate Staff ID before comparing this member.
      </td></tr>}
      {fields.filter(field => before?.amounts[field] || after?.amounts[field]).map(field => {
        const left = before?.amounts[field]
        const right = after?.amounts[field]
        const delta = difference(left, right)
        return (
          <tr key={field} className="ledger-component" data-change={!ambiguous && !!delta}>
            <th scope="row">{components[field]}</th>
            <td>{left === undefined ? '' : money(left)}</td>
            <td>{right === undefined ? '' : money(right)}</td>
            <td className="ledger-delta">{!ambiguous && signed(delta)}</td>
            <td className="row-cue" />
          </tr>
        )
      })}
      {!ambiguous && <tr className="ledger-mobile-delta">
        <td colSpan={5}>Change: {signed(difference(before?.amounts.total, after?.amounts.total))}</td>
      </tr>}
    </>
  )
}

function Workbook({ columns, rows, open, toggle }: {
  columns: string[]; rows: LedgerRow[]; open: string; toggle: (key: string) => void
}) {
  return (
    <div className="admin-table-scroll" role="region" aria-label="Workbook columns" tabIndex={0}>
      <table className="admin-table ledger-book">
        <thead><tr>{columns.map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
        <tbody>
          {rows.map(row => <Fragment key={row.key}>
            <tr className="openable" data-open={open === row.key} onClick={() => toggle(row.key)}>
              {row.cells.map((cell, i) => <td key={columns[i]}>
                {i === 1 ? <button type="button" aria-expanded={open === row.key}>{cell}<ChevronRight size={16} /></button> : cell}
              </td>)}
            </tr>
            {open === row.key && <tr className="ledger-inline">
              <td colSpan={columns.length}><Breakdown member={row} /></td>
            </tr>}
          </Fragment>)}
        </tbody>
      </table>
    </div>
  )
}

export function LedgerTable({ columns, rows, period, previous, memberCount }: {
  columns: string[]; rows: LedgerRow[]; period: string; memberCount: number
  previous?: { period: string; rows: LedgerRow[] }
}) {
  const { get, update } = useListFilters()
  const query = get('q')
  const group = filters.find(item => item.value === get('filter'))?.value ?? 'all'
  const changesOnly = !!previous && get('changes') === '1'
  const workbook = !previous && get('workbook') === '1'
  const [limit, setLimit] = useState(size)
  const [open, setOpen] = useState('')
  function filter(params: Record<string, string>) {
    setLimit(size)
    setOpen('')
    update(params)
  }
  const toggle = (key: string) => setOpen(open === key ? '' : key)
  const filtered = rows.filter(row => matches(row, query, group))
  const pairs = previous ? compareRows(previous.rows, rows).filter(pair =>
    matches(pair.before, query, group) || matches(pair.after, query, group)) : []
  const results = changesOnly ? pairs.filter(pair => pair.changed) : pairs
  const count = previous ? results.length : filtered.length
  const beforeTotal = sum(pairs.flatMap(pair => pair.before || []), 'total')
  const afterTotal = sum(pairs.flatMap(pair => pair.after || []), 'total')
  const visible = filtered.slice(0, limit)
  const subtotal = query.trim() || group !== 'all'
  return (
    <section className="ledger" aria-label={previous ? 'Compare deductions' : 'Monthly ledger'}>
      <div className="admin-table-toolbar">
        <ListSearch value={query} onChange={q => filter({ q })} />
        {!previous && <SmartSelect className="admin-filter-select" label="Filter members" searchable={false}
          options={filters} value={group} onChange={value => filter({ filter: value === 'all' ? '' : value })} />}
        {previous && group !== 'all' && <button className="admin-inline-link" onClick={() => filter({ filter: '' })}>
          Clear {filters.find(item => item.value === group)?.label.toLowerCase()} filter
        </button>}
        {previous
          ? <button type="button" className="btn-primary" onClick={() => filter({ changes: changesOnly ? '' : '1' })}>
            {changesOnly ? 'Show all members' : 'Show changes only'}
          </button>
          : <button type="button" className="btn-primary" onClick={() => filter({ workbook: workbook ? '' : '1' })}>
            {workbook ? 'Show summary' : 'View workbook'}
          </button>}
      </div>
      {previous && !!pairs.length && (
        <dl className="ledger-summary">
          <div><dt>{previous.period}</dt><dd>{money(beforeTotal)}</dd></div>
          <div><dt>{period}</dt><dd>{money(afterTotal)}</dd></div>
          <div><dt>Net change</dt><dd>{signed(difference(beforeTotal, afterTotal))}</dd></div>
        </dl>
      )}
      {count === 0 ? (
        <p className="admin-empty" role="status">
          {changesOnly && pairs.length ? 'No deductions changed between these months.'
            : subtotal ? 'No matching members.' : 'No deductions recorded.'}
        </p>
      ) : workbook ? <Workbook rows={visible} columns={columns} open={open} toggle={toggle} /> : (
        <div className="admin-table-scroll">
          <table className={'admin-table ledger-summary-table' + (previous ? ' ledger-comparison' : '')}>
            <thead>
              <tr>
                <th scope="col">Member</th>
                {previous ? <>
                  <th scope="col">{previous.period}</th><th scope="col">{period}</th>
                  <th scope="col" className="ledger-delta">Change</th>
                </> : <>
                  <th scope="col" className="ledger-saving">Savings</th>
                  <th scope="col" className="ledger-extra">Loan</th>
                  <th scope="col" className="ledger-extra">Commodity</th>
                  <th scope="col" className="ledger-extra">Fees</th>
                  <th scope="col">Total</th>
                </>}
                <th className="row-cue" aria-label="Breakdown" />
              </tr>
            </thead>
            <tbody>
              {previous ? results.slice(0, limit).map(pair => {
                const { before, after, ambiguous, key } = pair
                const delta = difference(before?.amounts.total, after?.amounts.total)
                const note = ambiguous ? 'Check ID' : pair.changed && !delta ? 'Breakdown changed' : undefined
                return <MemberRow key={key} member={(after ?? before)!} expanded={open === key} toggle={() => toggle(key)}
                  note={note} cells={<>
                    <td>{before ? money(before.amounts.total) : ambiguous ? 'Unmatched' : 'Added'}</td>
                    <td className="ledger-amount">{after ? money(after.amounts.total) : ambiguous ? 'Unmatched' : 'Not listed'}</td>
                    <td className="ledger-delta">{note ?? signed(delta)}</td>
                  </>}>
                  <Changes pair={pair} />
                </MemberRow>
              }) : visible.map(member => (
                <MemberRow key={member.key} member={member} expanded={open === member.key}
                  toggle={() => toggle(member.key)} cells={<Totals rows={[member]} />}>
                  <tr className="ledger-inline"><td colSpan={7}><Breakdown member={member} /></td></tr>
                </MemberRow>
              ))}
            </tbody>
            {!previous && (
              <tfoot><tr>
                <th scope="row">{subtotal ? 'Subtotal' : 'Total'}<small>{filtered.length} {filtered.length === 1 ? 'member' : 'members'}</small></th>
                <Totals rows={filtered} /><td className="row-cue" />
              </tr></tfoot>
            )}
          </table>
        </div>
      )}
      <ShowMore count={limit} total={count} onClick={() => setLimit(limit + size)} />
      {!previous && memberCount > rows.length && <p className="ledger-members">{memberCount} members in total</p>}
    </section>
  )
}
