'use client'

import { paginationState } from '@/components/ui/pagination-state'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import { AdminStats } from '@/components/admin/admin-ui'
import { ShowMore, useListFilters } from '@/components/admin/list-controls'

export function Amount({ value, unknown = false }: { value: number; unknown?: boolean }) {
  return <span className="account-money">{unknown ? 'Not recorded' : formatCurrency(value)}</span>
}

export function BalanceStrip({
  collected,
  paid,
  outstanding,
  label = 'Amount received',
  charges = 0,
  outstandingLabel = 'Outstanding',
  note,
  period,
}: {
  collected: number
  paid: number
  outstanding: number
  label?: string
  charges?: number
  outstandingLabel?: string
  note?: string
  period?: string | null
}) {
  const unknown = collected <= 0 && (paid > 0 || outstanding > 0)
  if (!collected && !paid && !outstanding) return null
  return (
    <section className="member-summary" aria-label="Account balances">
      <AdminStats items={[
        { label, value: unknown ? 'Not recorded' : formatCurrency(collected) },
        ...(charges > 0 ? [{ label: 'Admin fee', value: formatCurrency(charges) }] : []),
        { label: 'Repaid', value: formatCurrency(paid) },
        { label: outstandingLabel, value: unknown && !outstanding ? 'Not recorded' : formatCurrency(outstanding) },
      ]} />
      {unknown && <p className="ledger-warning">Ask your admin to confirm the original amount.</p>}
      {(note || period) && <p className="admin-form-note">
        {note}{note && period ? ' ' : ''}{period && 'Records through ' + monthLabel(period) + '.'}
      </p>}
    </section>
  )
}

export function monthLabel(value: string) {
  const match = value.match(/^(\d{4})-(\d{2})/)
  if (!match) return value
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)).toLocaleDateString('en-GB', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export function shortDate(value: string) {
  return new Date(value).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Africa/Lagos',
  })
}

export function readable(value: string) {
  if (value === 'AWAITING_DISBURSEMENT') return 'Awaiting transfer'
  return value
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/^./, (first) => first.toUpperCase())
}

export function FilterTabs({
  options,
  value,
  onChange,
  label = 'Filter records',
}: {
  options: { value: string; label: string }[]
  value: string
  onChange: (value: string) => void
  label?: string
}) {
  return (
    <div className="admin-view-tabs" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          type="button"
          key={option.value}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function RequestList({ rows, onOpen, title, empty }: {
  rows: { id: string; title: string; status: string; date: string; amount: ReactNode; detail?: string }[]
  onOpen: (id: string) => void
  title: string
  empty?: string
}) {
  const { get, update } = useListFilters()
  const [limit, setLimit] = useState(8)
  const statuses = [...new Set(rows.map(row => row.status))]
  const filter = statuses.includes(get('status')) ? get('status') : ''
  const filtered = filter ? rows.filter(row => row.status === filter) : rows
  if (!rows.length) return empty ? <p className="admin-empty">{empty}</p> : null
  return (
    <section className="member-section" aria-label={title}>
      <h2>{title}</h2>
      {statuses.length > 1 && <FilterTabs label="Filter requests" value={filter}
        options={[{ value: '', label: 'All' }, ...statuses.map(value => ({ value, label: readable(value) }))]}
        onChange={status => { setLimit(8); update({ status }) }} />}
      {filtered.slice(0, limit).map(row => (
        <button className="admin-review-row" type="button" key={row.id} onClick={() => onOpen(row.id)} aria-haspopup="dialog">
          <span className="admin-review-identity">
            <strong>{row.title}</strong>
            <small>{shortDate(row.date)}</small>
            {row.detail && <small>{row.detail}</small>}
          </span>
          <span className="admin-review-amount">
            <strong>{row.amount}</strong>
            <small data-status={row.status}>{readable(row.status)}</small>
          </span>
          <ChevronRight size={18} aria-hidden />
        </button>
      ))}
      <ShowMore count={limit} total={filtered.length} onClick={() => setLimit(limit + 8)} />
    </section>
  )
}

export function DetailRows({ rows }: { rows: { id?: string; label: string; value: ReactNode }[] }) {
  return (
    <dl className="account-details">
      {rows.map((row) => (
        <div key={row.id ?? row.label}>
          <dt>{row.label}</dt>
          <dd>{row.value ?? 'Not recorded'}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  children,
  busy = false,
}: {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  children: ReactNode
  busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current
    if (!open || !dialog) return
    const focused = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    dialog.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      dialog.close()
      document.body.style.overflow = overflow
      focused?.focus()
    }
  }, [open])
  return (
    <dialog
      ref={ref}
      className="account-drawer"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) {
          const rect = event.currentTarget.getBoundingClientRect()
          if (
            event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top ||
            event.clientY > rect.bottom
          )
            onClose()
        }
      }}
    >
      <header>
        <div>
          <h2 id={titleId}>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button
          type="button"
          className="account-icon-button"
          aria-label="Close details"
          disabled={busy}
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </header>
      {open && <div className="account-drawer-body">{children}</div>}
    </dialog>
  )
}

export function Pagination({
  page,
  total,
  size,
  onChange,
}: {
  page: number
  total: number
  size: number
  onChange: (page: number) => void
}) {
  const { page: currentPage, pages, start, end } = paginationState(page, total, size)
  return (
    <footer className="account-pagination">
      <span>{total ? `${start + 1}-${end} of ${total}` : '0 records'}</span>
      <div>
        <button
          type="button"
          aria-label="Previous page"
          disabled={currentPage <= 1}
          onClick={() => onChange(currentPage - 1)}
        >
          <ChevronLeft size={16} />
        </button>
        <span>
          {currentPage} / {pages}
        </span>
        <button
          type="button"
          aria-label="Next page"
          disabled={currentPage >= pages}
          onClick={() => onChange(currentPage + 1)}
        >
          <ChevronRight size={16} />
        </button>
      </div>
    </footer>
  )
}

export function RepaymentHistory({ payments }: {
  payments: { id: string; amount: number; date: string }[]
}) {
  if (!payments.length) return null
  return (
    <section className="account-detail-section">
      <h3>Repayment history</h3>
      <DetailRows rows={payments.map(payment => ({
        id: payment.id, label: shortDate(payment.date), value: <Amount value={payment.amount} />,
      }))} />
    </section>
  )
}
