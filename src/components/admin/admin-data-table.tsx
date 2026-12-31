'use client'

import { Fragment, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { SmartSelect } from '@/components/ui/smart-select'
import { ListSearch, ShowMore, useListFilters } from './list-controls'

export type AdminTableRow = {
  key: string
  cells: ReactNode[]
  searchText: string
  category?: string | string[]
  details?: ReactNode
  href?: string
}

export function AdminDataTable({
  columns, rows, title = 'Records', categories = [], prefix, searchable = true, searchLabel, numeric = [], compact = [], pageSize = 20,
}: {
  columns: string[]
  rows: AdminTableRow[]
  title?: string
  pageSize?: number
  searchable?: boolean
  prefix?: string
  searchLabel?: string
  numeric?: number[]
  compact?: number[]
  categories?: { value: string; label: string }[]
}) {
  const { get, update } = useListFilters(prefix)
  const query = searchable ? get('q') : ''
  const category = categories.find(item => item.value === get('filter'))?.value || 'all'
  const [count, setCount] = useState(pageSize)
  const [open, setOpen] = useState('')
  const filtered = rows.filter(row => (category === 'all' || (Array.isArray(row.category) ? row.category.includes(category) : row.category === category)) &&
    row.searchText.toLowerCase().includes(query.trim().toLowerCase()))
  const expandable = rows.some(row => row.details || row.href)
  const style = (i: number) => [numeric.includes(i) && 'amount-cell', compact.includes(i) && 'wide-cell'].filter(Boolean).join(' ')
  function filter(params: Record<string, string>) {
    setCount(pageSize)
    setOpen('')
    update(params)
  }
  return (
    <section aria-label={title} className="admin-panel">
      {searchable && <div className="admin-table-toolbar">
        <ListSearch value={query} label={searchLabel} onChange={q => filter({ q })} />
        {!!categories.length && <SmartSelect
          className="admin-filter-select" label="Filter members" value={category} searchable={false}
          options={[{ value: 'all', label: 'All members' }, ...categories]}
          onChange={value => filter({ filter: value === 'all' ? '' : value })} />}
      </div>}
      <div className="admin-table-scroll">
        <table className="admin-table">
          <thead>
            <tr>
              {columns.map((column, i) => <th scope="col" key={column} className={style(i)}>{column}</th>)}
              {expandable && <th aria-label="Details" className="row-cue" />}
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, count).map(row => {
              const active = open === row.key
              const toggle = () => setOpen(active ? '' : row.key)
              return <Fragment key={row.key}>
                <tr className={row.href || row.details ? 'openable' : undefined} data-open={active}
                  onClick={event => {
                    if ((event.target as Element).closest('a,button')) return
                    if (row.href) event.currentTarget.querySelector('a')?.click()
                    else if (row.details) toggle()
                  }}>
                  {row.cells.map((cell, i) => <td className={style(i)} key={columns[i]}>
                    {i === 0 && row.details
                      ? <button type="button" aria-expanded={active} onClick={toggle}>{cell}</button>
                      : cell}
                  </td>)}
                  {expandable && <td className="row-cue">{(row.href || row.details) && <ChevronRight size={18} aria-hidden />}</td>}
                </tr>
                {active && row.details && <tr className="ledger-inline">
                  <td colSpan={columns.length + 1}>{row.details}</td>
                </tr>}
              </Fragment>
            })}
          </tbody>
        </table>
        {!filtered.length && <p role="status" className="admin-empty">No matching records.</p>}
      </div>
      <ShowMore count={count} total={filtered.length} onClick={() => setCount(count + pageSize)} />
    </section>
  )
}
