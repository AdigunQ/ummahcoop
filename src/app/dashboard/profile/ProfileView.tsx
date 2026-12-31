'use client'

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Eye, EyeOff } from 'lucide-react'
import { AdminHeading } from '@/components/admin/admin-ui'
import { useListFilters } from '@/components/admin/list-controls'
import { changePassword, updateProfile } from './actions'
import toast from 'react-hot-toast'
import { formatDate } from '@/lib/utils'
import { SmartSelect } from '@/components/ui/smart-select'
import {
  DEPARTMENT_OPTIONS,
  GRADE_LEVEL_OPTIONS,
  ORGANIZATION_OPTIONS,
  STATION_OPTIONS,
} from '@/lib/profile-options'

type MemberProfile = {
  name: string | null
  email: string
  phone: string | null
  staffId: string | null
  department: string | null
  organization: string | null
  station: string | null
  gradeLevel: string | null
  nextOfKinName: string | null
  nextOfKinPhone: string | null
  nextOfKinEmail: string | null
  nextOfKinRelationship: string | null
  bankName: string | null
  bankAccountNumber: string | null
  bankAccountName: string | null
  createdAt: string
}
const fieldKeys = [
  'name',
  'email',
  'phone',
  'organization',
  'department',
  'station',
  'gradeLevel',
  'nextOfKinName',
  'nextOfKinPhone',
  'nextOfKinEmail',
  'nextOfKinRelationship',
  'bankName',
  'bankAccountNumber',
  'bankAccountName',
] as const
type FieldKey = (typeof fieldKeys)[number]
type Draft = Record<FieldKey, string>
type Tab = 'personal' | 'employment' | 'kin' | 'bank' | 'security'
const sections = [
  { id: 'personal', label: 'Personal' },
  { id: 'employment', label: 'Employment' },
  { id: 'kin', label: 'Next of kin' },
  { id: 'bank', label: 'Bank account' },
  { id: 'security', label: 'Security' },
] as const

const orgNames: Record<string, string> = {
  FAAN: 'Federal Airports Authority of Nigeria',
  AAAU: 'African Aviation and Aerospace University',
  NCAA: 'Nigerian Civil Aviation Authority',
  NCAT: 'Nigerian College of Aviation Technology',
  NAMA: 'Nigerian Airspace Management Agency',
  NiMet: 'Nigerian Meteorological Agency',
  NSIB: 'Nigerian Safety Investigation Bureau',
}
function makeDraft(member: MemberProfile): Draft {
  const result = Object.fromEntries(fieldKeys.map((key) => [key, member[key] || ''])) as Draft
  const staff = (member.staffId || '').toLowerCase()
  const email = result.email.toLowerCase()
  if (
    email.endsWith('@internal.ummahcoop') ||
    email === `${staff}@faan-ummah.coop` ||
    email === `${staff}@ummahcoop.org` ||
    email.startsWith(`member-${staff}@`)
  )
    result.email = ''
  return result
}

export default function ProfileView({
  member,
  mustChangePassword = false,
}: {
  member: MemberProfile
  mustChangePassword?: boolean
}) {
  const router = useRouter()
  const { get, update } = useListFilters()
  const tab = mustChangePassword ? 'security' : sections.find(section => section.id === get('section'))?.id ?? 'personal'
  const setTab = (section: Tab) => update({ section })
  const [saved, setSaved] = useState<Draft>(() => makeDraft(member))
  const [draft, setDraft] = useState<Draft>(() => makeDraft(member))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const changedKeys = fieldKeys.filter((key) => draft[key] !== saved[key])
  const dirty = changedKeys.length > 0
  const syncedMember = useRef(member)
  useEffect(() => {
    if (syncedMember.current === member || dirty || saving) return
    syncedMember.current = member
    const fresh = makeDraft(member)
    setSaved(fresh)
    setDraft(fresh)
  }, [member, dirty, saving])
  function set(field: FieldKey, value: string) {
    setDraft((current) => ({ ...current, [field]: value }))
    setError('')
  }
  function discard() {
    setDraft({ ...saved })
    setError('')
  }
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!dirty || saving) return
    if (!draft.name.trim()) {
      setError('Please enter your full name.')
      setTab('personal')
      return
    }
    const data = new FormData()
    for (const key of changedKeys) data.set(key, draft[key])
    setSaving(true)
    setError('')
    try {
      const result = await updateProfile(data)
      if (result?.error) {
        setError(result.error)
        return
      }
      setSaved({ ...draft })
      toast.success('Your profile is up to date.')
      router.refresh()
    } catch {
      setError('Your changes could not be saved. Please try again.')
    } finally {
      setSaving(false)
    }
  }
  function input(key: FieldKey, label: string, type = 'text') {
    return (
      <label>{label}
        <input type={type} name={key} value={draft[key]} onChange={event => set(key, event.target.value)}
          data-testid={`profile-${key}-input`} className="settings-input" required={key === 'name'} disabled={saving}
          autoComplete={key === 'phone' ? 'tel' : ['name', 'email'].includes(key) ? key : 'off'} />
      </label>
    )
  }

  return (
    <div className="admin-page member-page">
      <AdminHeading title="My profile"
        description={<span className="member-meta">
          <span>Staff ID {member.staffId || 'Not assigned'}</span><span>Joined {formatDate(member.createdAt)}</span>
        </span>}
        actions={!mustChangePassword &&
          <Link href="/dashboard/savings-changes?view=member" className="btn-ghost">Change savings</Link>} />
      <section>
        {!mustChangePassword && <nav className="admin-view-tabs" aria-label="Profile sections">
          {sections.map(item => (
            <button key={item.id} type="button" disabled={saving} aria-pressed={tab === item.id}
              onClick={() => { setTab(item.id); setError('') }}>
              {item.label}
            </button>
          ))}
        </nav>}
        {tab === 'security'
          ? <PasswordSettings mustChangePassword={mustChangePassword} />
          : <form method="post" onSubmit={save} className="member-form" data-testid="profile-settings-form">
            <div key={tab} className="member-fields">
              {tab === 'personal' && <>
                <div className="member-span">{input('name', 'Full name')}</div>
                {input('email', 'Email address', 'email')}
                {input('phone', 'Phone number', 'tel')}
              </>}
              {tab === 'employment' && <>
                <SettingsField label="Organization">
                  <SmartSelect name="organization" label="Organization" data-testid="profile-organization-input"
                    value={draft.organization} onChange={value => set('organization', value)} disabled={saving}
                    options={[ORGANIZATION_OPTIONS[0], ...ORGANIZATION_OPTIONS.slice(1).sort((a, b) => a.localeCompare(b))]
                      .map(value => ({ value, label: value, description: orgNames[value] }))} />
                </SettingsField>
                <SettingsField label="Department">
                  <SmartSelect name="department" label="Department" data-testid="profile-department-input"
                    value={draft.department} onChange={value => set('department', value)} disabled={saving}
                    options={DEPARTMENT_OPTIONS} />
                </SettingsField>
                <SettingsField label="Station">
                  <SmartSelect name="station" label="Station" data-testid="profile-station-input"
                    value={draft.station} onChange={value => set('station', value)} disabled={saving}
                    options={STATION_OPTIONS.map(value => ({
                      value, label: value.split(' - ')[0], description: value.split(' - ')[1],
                    }))} />
                </SettingsField>
                <SettingsField label="Grade level">
                  <SmartSelect name="gradeLevel" label="Grade level" data-testid="profile-grade-level-input"
                    value={draft.gradeLevel} onChange={value => set('gradeLevel', value)} disabled={saving}
                    options={GRADE_LEVEL_OPTIONS} />
                </SettingsField>
              </>}
              {tab === 'kin' && <>
                {input('nextOfKinName', 'Full name')}
                {input('nextOfKinRelationship', 'Relationship')}
                {input('nextOfKinPhone', 'Phone number', 'tel')}
                {input('nextOfKinEmail', 'Email address', 'email')}
              </>}
              {tab === 'bank' && <>
                <div className="member-span">{input('bankName', 'Bank name')}</div>
                {input('bankAccountNumber', 'Account number')}
                {input('bankAccountName', 'Account holder name')}
              </>}
            </div>
            {error && <p role="alert">{error}</p>}
            <footer className="member-footer">
              {dirty && <>
                <span role="status">{changedKeys.length} unsaved change{changedKeys.length === 1 ? '' : 's'}</span>
                <button type="button" onClick={discard} disabled={saving} className="btn-ghost"
                  data-testid="profile-discard">Discard</button>
              </>}
              <button type="submit" disabled={!dirty || saving} className="btn-primary" data-testid="profile-save">
                {saving ? 'Saving...' : 'Save changes'}
              </button>
            </footer>
          </form>}
      </section>
    </div>
  )
}

function SettingsField({ label, children }: { label: string; children: ReactNode }) {
  return <div className="member-field"><span>{label}</span>{children}</div>
}

function PasswordSettings({ mustChangePassword }: { mustChangePassword: boolean }) {
  const router = useRouter()
  const [values, setValues] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [visible, setVisible] = useState<Record<string, boolean>>({})
  const checks = [
    { label: 'At least 6 characters', done: values.newPassword.length >= 6 },
    {
      label: 'Different from your current password',
      done: !!values.newPassword && values.newPassword !== values.currentPassword,
    },
    {
      label: 'Both new passwords match',
      done: !!values.newPassword && values.newPassword === values.confirmPassword,
    },
  ]
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    setError('')
    const data = new FormData()
    Object.entries(values).forEach(([key, value]) => data.set(key, value))
    try {
      const result = await changePassword(data)
      if (result?.error) {
        setError(result.error)
        return
      }
      setValues({ currentPassword: '', newPassword: '', confirmPassword: '' })
      toast.success('Password updated.')
      if (mustChangePassword) window.location.assign('/dashboard')
      else router.refresh()
    } catch {
      setError('Could not update your password. Please try again.')
    } finally {
      setSaving(false)
    }
  }
  return (
    <form method="post" onSubmit={submit} className="member-form member-password">
      <h2>Change password</h2>
      {mustChangePassword && <p role="status">Set a new password to continue. Your initial password is your Staff ID.</p>}
        <div className="space-y-5">
          {(
            [
              ['currentPassword', 'Current password'],
              ['newPassword', 'New password'],
              ['confirmPassword', 'Confirm new password'],
            ] as const
          ).map(([key, label]) => (
            <SettingsField key={key} label={label}>
              <div className="relative">
                <input
                  name={key}
                  aria-label={label}
                  value={values[key]}
                  onChange={(event) => {
                    setValues((current) => ({ ...current, [key]: event.target.value }))
                    setError('')
                  }}
                  type={visible[key] ? 'text' : 'password'}
                  required
                  minLength={key === 'currentPassword' ? undefined : 6}
                  autoComplete={key === 'currentPassword' ? 'current-password' : 'new-password'}
                  className="settings-input !pr-12"
                  disabled={saving}
                />
                <button
                  type="button"
                  aria-label={`${visible[key] ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
                  onClick={() => setVisible((current) => ({ ...current, [key]: !current[key] }))}
                  className="absolute right-1 top-1/2 -translate-y-1/2 p-3 text-muted-foreground"
                >
                  {visible[key] ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </SettingsField>
          ))}
        </div>
      {values.newPassword && checks.some(check => !check.done) &&
        <ul className="admin-form-note" aria-live="polite">
          {checks.filter(check => !check.done).map(check => <li key={check.label}>{check.label}</li>)}
        </ul>}
      {error && <p role="alert">{error}</p>}
      <footer className="member-footer">
        <button type="submit" className="btn-primary"
          disabled={saving || !values.currentPassword || checks.some(check => !check.done)}>
          {saving ? 'Saving...' : 'Update password'}
        </button>
      </footer>
    </form>
  )
}
