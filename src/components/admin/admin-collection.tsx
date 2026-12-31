'use client'

import { Children, isValidElement, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { Drawer } from '@/components/member/account-ui'
import { useFormStatus } from 'react-dom'
import { ListSearch, ShowMore, useListFilters } from './list-controls'

type Group = { value: string; title: string; content: ReactNode; count: number }

export function ReviewQueue({ groups, empty }: { groups: Group[]; empty: string }) {
  const { get, update } = useListFilters()
  const tabs = groups.filter(group => group.count > 0)
  const active = tabs.find(group => group.value === get('tab')) ?? tabs[0]
  if (!active) return <p className="admin-empty">{empty}</p>
  return (
    <section className="admin-panel" aria-label="Review requests">
      {tabs.length > 1 ? (
        <div className="admin-view-tabs" role="group" aria-label="Review lists">
          {tabs.map(group => (
            <button type="button" aria-pressed={group === active} key={group.value}
              onClick={() => update({ tab: group.value, q: '', filter: '' })}>
              {group.title}
            </button>
          ))}
        </div>
      ) : <h2>{active.title}</h2>}
      <div key={active.value}>{active.content}</div>
    </section>
  )
}

export function AdminCollection({ children, label, prefix, searchable = true }: {
  children: ReactNode
  label?: string
  prefix?: string
  searchable?: boolean
}) {
  const { get, update } = useListFilters(prefix)
  const query = searchable ? get('q') : ''
  const [count, setCount] = useState(8)
  const filtered = Children.toArray(children).filter(child =>
    isValidElement<{ searchText?: string }>(child) &&
    (child.props.searchText || '').toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <div className="admin-collection">
      {searchable && <div className="admin-collection-toolbar">
        <ListSearch value={query} label={label} onChange={q => { setCount(8); update({ q }) }} />
      </div>}
      <div className="admin-collection-list">
        {filtered.slice(0, count)}
        {!filtered.length && <p className="admin-empty" role="status">No matching records.</p>}
      </div>
      <ShowMore count={count} total={filtered.length} onClick={() => setCount(count + 8)} />
    </div>
  )
}

export function readableStatus(value: string) {
  const text = value.replaceAll('_', ' ').toLowerCase()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function AdminReviewItem({ heading, meta, status, amount, children }: {
  heading: string
  meta?: string
  status?: string
  amount?: string
  searchText?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="admin-review-row" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <span className="admin-review-identity">
          <strong>{heading}</strong>
          {meta && <small>{meta}</small>}
        </span>
        <span className="admin-review-amount">
          {amount && <strong>{amount}</strong>}
          {status && <small data-status={status}>{readableStatus(status)}</small>}
        </span>
        <ChevronRight size={18} aria-hidden />
      </button>
      <Drawer open={open} onClose={() => setOpen(false)} title={heading} subtitle={meta}>
        <div className="admin-review-detail">{children}</div>
      </Drawer>
    </>
  )
}

export function AdminSubmit({
  children,
  pendingLabel = 'Saving…',
  className = 'btn-primary',
  disabled = false,
  ...rest
}: {
  children: ReactNode
  pendingLabel?: string
  className?: string
  disabled?: boolean
  formNoValidate?: boolean
  name?: string
  value?: string
}) {
  const { pending } = useFormStatus()
  return (
    <button type="submit" {...rest} disabled={disabled || pending} className={className}>
      {pending ? pendingLabel : children}
    </button>
  )
}
