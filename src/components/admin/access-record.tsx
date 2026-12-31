'use client'

import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { SmartSelect } from '@/components/ui/smart-select'
import { AdminSubmit } from './admin-collection'

export function AccessRecord({
  name,
  staffId,
  currentLabel,
  currentBundle,
  codes,
  options,
  action,
  memberId,
}: {
  name: string
  staffId: string | null
  currentLabel: string
  currentBundle: string
  codes: string[]
  options: { value: string; label: string; description: string }[]
  action: (data: FormData) => Promise<void>
  memberId: string
  searchText?: string
}) {
  const [role, setRole] = useState(currentBundle)
  return (
    <details className="admin-access-record">
      <summary>
        <div>
          <strong>{name}</strong>
          <small>Staff ID {staffId || 'Not set'}</small>
        </div>
        <span className="admin-tag">{currentLabel}</span>
        <ChevronDown size={16} />
      </summary>
      <div className="admin-access-editor">
        <section>
          <h3>Current permissions</h3>
          {codes.length ? (
            <div className="admin-permissions">
              {codes.map((code) => (
                <span key={code}>{code}</span>
              ))}
            </div>
          ) : (
            <p>Member access only. No administration permissions.</p>
          )}
        </section>
        <form action={action}>
          <input type="hidden" name="memberId" value={memberId} />
          <span className="admin-field-label">Access role</span>
          <SmartSelect name="bundle" label={'Access role for ' + name}
            value={role} options={options} searchable={false} onChange={setRole} />
          <p>{options.find(option => option.value === role)?.description}</p>
          <AdminSubmit disabled={currentBundle === role} pendingLabel="Updating access…">Update access</AdminSubmit>
        </form>
      </div>
    </details>
  )
}
