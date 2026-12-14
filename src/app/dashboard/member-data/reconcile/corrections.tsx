'use client'

import { useActionState } from 'react'
import { formatCurrency } from '@/lib/utils'
import type { runCorrections } from '@/lib/thrift-corrections'

export type Review = { error?: string; input?: string; posted?: boolean; batch?: Awaited<ReturnType<typeof runCorrections>> }

export function Corrections({ action }: { action: (state: Review, form: FormData) => Promise<Review> }) {
  const [state, submit, pending] = useActionState(action, {})
  const { batch, posted } = state
  return (
    <details className="card p-5">
      <summary className="cursor-pointer font-semibold">Reconcile confirmed thrift deductions</summary>
      <form action={submit} className="mt-4 space-y-4">
        {state.error && <p role="alert">{state.error}</p>}
        {(!batch || posted) && <>
          <p>Only use verified thrift plus the monthly fee for the last three closed months. Exclude mixed deductions and prior credits.</p>
          <label className="block">Tab-separated file (.tsv)
            <input className="mt-2 block w-full" type="file" name="file" accept=".tsv" required />
          </label>
          <p className="text-sm">Columns: Staff ID, Name, Month (YYYY-MM), Balance before batch, Gross, Thrift. Use whole amounts without commas.</p>
          <button className="btn-primary" disabled={pending}>Preview corrections</button>
        </>}
        {batch && <>
          <p className="font-semibold" role="status">{posted ? 'Posted' : 'Preview only'}: {batch.members.length} members, {batch.count} credits, {formatCurrency(batch.total)}</p>
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-surface"><tr>{['Staff ID','Member','Months','Before','Credit','After'].map(h => <th className="p-2" key={h}>{h}</th>)}</tr></thead>
              <tbody>{batch.members.map(m => <tr key={m.staffId} className="border-t">
                {[m.staffId,m.name,m.periods,...[m.before,m.increase,m.after].map(formatCurrency)].map((v,i) => <td className="p-2" key={i}>{v}</td>)}
              </tr>)}</tbody>
            </table>
          </div>
          {!posted && <>
            <label className="flex items-center gap-3"><input type="checkbox" name="confirmed" required />
              I verified these amounts against settled payroll and checked prior credits.
            </label>
            <button className="btn-primary" disabled={pending}>Post {batch.count} thrift credits</button>
            <button type="submit" name="cancel" value="yes" formNoValidate className="btn-ghost" disabled={pending}>Cancel</button>
          </>}
        </>}
      </form>
    </details>
  )
}
