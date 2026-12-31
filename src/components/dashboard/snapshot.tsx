import type { ReactNode } from 'react'
import { formatCurrency } from '@/lib/utils'

export function SavingsCard({ title, thrift, special, control, hidden = false, monthlyThrift = 0, monthlySpecial = 0 }: {
  title: string
  thrift: number
  special: number
  control?: ReactNode
  hidden?: boolean
  monthlyThrift?: number
  monthlySpecial?: number
}) {
  const money = (amount: number) => hidden ? '••••••' : formatCurrency(amount)
  return (
    <section className="member-balances" aria-label="Savings">
      <div>
        <span>{title}{control}</span>
        <strong data-testid="total-savings">{money(thrift + special)}</strong>
        <small>{money(monthlyThrift + monthlySpecial)} monthly</small>
      </div>
      <div>
        <span>Thrift savings</span>
        <strong data-testid="thrift-savings">{money(thrift)}</strong>
        <small>{money(monthlyThrift)} monthly</small>
      </div>
      <div>
        <span>Special savings</span>
        <strong data-testid="special-savings">{money(special)}</strong>
        <small>{money(monthlySpecial)} monthly</small>
      </div>
    </section>
  )
}
