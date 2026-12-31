'use client'

import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { SmartSelect } from '@/components/ui/smart-select'

type Option = { period: string; label: string }

export function PeriodPicker({ options, value, compare, status, previousStatus }: {
  options: Option[]; value: string; compare?: string; status: string; previousStatus?: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const earlier = options.filter(option => option.period < value)
  function navigate(period: string, previous?: string) {
    const next = new URLSearchParams(window.location.search)
    next.set('period', period)
    if (previous) {
      next.set('compare', previous)
      next.delete('workbook')
    } else {
      next.delete('compare')
      next.delete('changes')
    }
    next.delete('outside-q')
    start(() => router.push('/dashboard/member-data?' + next, { scroll: false }))
  }
  function toggleComparison() {
    if (compare) return navigate(value)
    const previous = earlier.at(-1)
    if (previous) return navigate(value, previous.period)
    const following = options.find(option => option.period > value)
    if (following) navigate(following.period, value)
  }
  const picker = (list: Option[], selected: string, label: string, state?: string, earlierMonth = false) => (
    <div className="ledger-date">
      <span data-projection={state === 'Projected' || state === 'Scheduled'}>{state}</span>
      <SmartSelect label={label} value={selected} disabled={pending}
        searchable={list.length > 8} className="ledger-month"
        onChange={month => earlierMonth ? navigate(value, month) : navigate(month, compare)}
        options={list.map(option => ({ label: option.label, value: option.period }))} />
    </div>
  )
  return (
    <div className="ledger-dates" aria-busy={pending}>
      {compare && picker(earlier, compare, 'Earlier month', previousStatus, true)}
      {picker(compare ? options.filter(option => option.period > compare) : options, value,
        compare ? 'Later month' : 'Ledger month', status)}
      {options.length > 1 && <button className="btn-ghost" type="button" disabled={pending}
        onClick={toggleComparison}>
        {compare ? 'Monthly ledger' : 'Compare months'}
      </button>}
    </div>
  )
}
