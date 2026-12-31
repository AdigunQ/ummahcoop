'use client'

import { type ReactNode } from 'react'
import { useListFilters } from './list-controls'
import { ShieldAlert } from 'lucide-react'

export function ImportWorkspace({
  workbook,
  replace,
}: {
  workbook: ReactNode
  replace: ReactNode
}) {
  const { get, update } = useListFilters()
  const advanced = get('method') === 'replace'
  return (
    <>
      <div className="admin-view-tabs" role="group" aria-label="Import method">
        <button type="button" aria-pressed={!advanced} onClick={() => update({ method: '' })}>
          Monthly workbook
        </button>
        <button type="button" aria-pressed={advanced} onClick={() => update({ method: 'replace' })}>
          Replace directory
        </button>
      </div>
      <div hidden={advanced}>{workbook}</div>
      <div hidden={!advanced} className="admin-panel admin-replace-panel">
        <div className="admin-caution">
          <ShieldAlert size={20} />
          <div>
            <h2>Replace the entire member directory</h2>
            <p>
              This permanently deletes all member accounts and their loans, payments, withdrawals,
              transactions and vouchers. The replacement records use existing-member fees.
            </p>
          </div>
        </div>
        {replace}
      </div>
    </>
  )
}
