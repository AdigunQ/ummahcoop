'use client'

import type { ledgerStatus } from '@/components/admin/monthly-ledger'
import { useListFilters } from '@/components/admin/list-controls'
import { useState } from 'react'
import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'

export type MonthPoint = {
  period: string
  label: string
  savingsBasis: number
  voucherTotal: number
  chargeRevenue: number
  newMemberFeeRevenue: number
  status: ReturnType<typeof ledgerStatus>
}

const compact = new Intl.NumberFormat('en-NG', { notation: 'compact', maximumSignificantDigits: 3 })

function axisStep(value: number) {
  if (!value) return 1
  const unit = 10 ** Math.floor(Math.log10(value / 4))
  return ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(n => n * unit * 4 >= value) ?? 10) * unit
}

export function PayrollChart({ data, analytics = false }: { data: MonthPoint[]; analytics?: boolean }) {
  const { get, update } = useListFilters()
  const range = !analytics && get('months') === '3' ? 3 : 6
  const fees = analytics && get('chart') === 'fees'
  const [active, setActive] = useState<string | null>(null)
  const months = data.slice(-range).map(row => ({
    ...row,
    primary: fees ? row.chargeRevenue : row.voucherTotal,
    secondary: fees ? row.newMemberFeeRevenue : row.savingsBasis,
  }))
  const step = axisStep(Math.max(0, ...months.flatMap(row => [row.primary, row.secondary])))
  const labels = fees ? ['Monthly fees', 'Form fees'] : ['Total deductions', 'Savings']
  const title = fees ? 'Fee breakdown' : 'Deduction trends'

  return (
    <section className="v-panel v-chart" aria-label={title}>
      <div className="v-head">
        <h2>{title}</h2>
        <div className="v-segment" role="group" aria-label={analytics ? 'Chart type' : 'Months to show'}>
          {analytics ? ['Deductions', 'Fees'].map((label, index) => (
            <button key={label} type="button" aria-pressed={fees === Boolean(index)}
              onClick={() => update({ chart: index ? 'fees' : '' })}>{label}</button>
          )) : [3, 6].map(n => (
            <button key={n} type="button" aria-pressed={n === range} aria-label={n + ' months'}
              onClick={() => update({ months: n === 6 ? '' : String(n) })}>{n}M</button>
          ))}
        </div>
      </div>
      <div className="v-legend">{labels.map(label => <span key={label}>{label}</span>)}</div>
      {months.some(m => m.primary || m.secondary) ? (
        <div className="v-plot">
          <div className="v-axis" aria-hidden="true">
            {[4, 3, 2, 1, 0].map(mark => <div key={mark}><span>₦{compact.format(step * mark)}</span></div>)}
          </div>
          <div className="v-bars">
            {months.map(row => {
              const first = formatCurrency(row.primary)
              const second = formatCurrency(row.secondary)
              const status = row.status
              return (
                <button key={row.period} type="button" className="v-month" aria-expanded={active === row.period}
                  aria-label={[row.label, status, labels[0], first, labels[1], second].join(' ')}
                  onPointerEnter={event => { if (event.pointerType === 'mouse') setActive(row.period) }}
                  onPointerLeave={() => setActive(null)}
                  onFocus={event => { if (event.target.matches(':focus-visible')) setActive(row.period) }}
                  onBlur={() => setActive(null)}
                  onClick={() => setActive(row.period)}
                  onKeyDown={event => { if (event.key === 'Escape') setActive(null) }}>
                  <i style={{ height: row.primary / (4 * step) * 100 + '%' }} />
                  <i style={{ height: row.secondary / (4 * step) * 100 + '%' }} />
                  <span>{row.label.split(' ')[0]}</span>
                  {active === row.period && (
                    <span className="v-tooltip" aria-hidden="true">
                      <b>{row.label} ({status})</b>
                      <span>{labels[0]} <b>{first}</b></span>
                      <span>{labels[1]} <b>{second}</b></span>
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      ) : <p className="v-empty">No {fees ? 'fees' : 'deductions'} in this period.</p>}
      <div className="v-chart-foot">
        {months.length > 0 && <span>{months[0].label} to {months[months.length - 1].label}</span>}
        {!analytics && <Link className="v-inline" href="/dashboard/analytics">Analytics <ArrowUpRight size={17} /></Link>}
      </div>
    </section>
  )
}
