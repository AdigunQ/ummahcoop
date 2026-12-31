'use client'

import { useSearchParams } from 'next/navigation'
import { Search } from 'lucide-react'

export function useListFilters(prefix = '') {
  const params = useSearchParams()
  const key = (field: string) => prefix ? prefix + '-' + field : field
  const get = (field: string) => params?.get(key(field)) ?? ''
  function update(fields: Record<string, string>) {
    // Local filtering must not re-fetch the financial datasets for every keystroke.
    const url = new URL(window.location.href)
    for (const [name, value] of Object.entries(fields)) {
      if (value) url.searchParams.set(key(name), value)
      else url.searchParams.delete(key(name))
    }
    window.history.replaceState(null, '', url)
  }
  return { get, update }
}

export function ListSearch({ label = 'Search name or Staff ID', value, onChange }: {
  label?: string; value: string; onChange: (value: string) => void
}) {
  return (
    <label className="admin-search">
      <Search size={18} aria-hidden />
      <input type="search" aria-label={label} placeholder={label}
        value={value} onChange={event => onChange(event.target.value)} />
    </label>
  )
}

export function ShowMore({ count, total, onClick }: { count: number; total: number; onClick: () => void }) {
  if (count >= total) return null
  return (
    <footer className="admin-more">
      <span role="status">1-{count} of {total}</span>
      <button type="button" onClick={onClick} className="btn-ghost">Show more</button>
    </footer>
  )
}
