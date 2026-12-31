import { getServerSession } from 'next-auth/next'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { PeriodPicker } from '@/components/admin/period-picker'
import { LedgerTable } from '@/components/ui/ledger-table'
import { ledgerStatus, type LedgerRow } from '@/components/admin/monthly-ledger'
import { UnscheduledMembers } from '@/components/admin/unscheduled-members'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { formatCurrency } from '@/lib/utils'
import { buildVoucherDataset, resolveVoucherPeriod, type VoucherRow } from '@/lib/vouchers'
import { getCurrentMemberLiveDataset, normalizeMemberDataStaffId, type UnscheduledMember } from '@/lib/current-member-data'
import { canAccessWithPrivileges, PRIVILEGE_CODES } from '@/lib/access'

type SearchParams = { period?: string; compare?: string }
type UploadedSnapshotRow = Record<string, unknown>

const ABANO_COLUMNS = [
  'Employee No.',
  'Employee Name',
  'Amount',
  'Month',
  'Monthly Saving',
  'Special Saving',
  'Loan',
  'Management Fee',
  'Commodity',
  'Monthly Fee',
  'Form Fee',
  'Total',
] as const

function toText(value: unknown): string {
  return String(value ?? '').trim()
}

function pickText(row: UploadedSnapshotRow, keys: string[]): string {
  for (const key of keys) {
    const value = toText(row[key])
    if (value) return value
  }
  return ''
}

function pickNumber(row: UploadedSnapshotRow, keys: string[]): number {
  for (const key of keys) {
    const value = row[key]
    if (value === undefined) continue
    const parsed = toNumber(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return 0
}

function buildAbanoFromSnapshotRow(
  row: UploadedSnapshotRow,
  selectedPeriod: string
): Record<string, unknown> {
  const staffId = pickText(row, ['Staff ID', 'Employee No.']) || '-'
  const name = pickText(row, ['Name', 'Employee Name']) || '-'
  const amount =
    pickNumber(row, ['Amount']) ||
    pickNumber(row, ['Total']) ||
    pickNumber(row, ['Thrift Savings', 'Monthly Saving']) +
      pickNumber(row, ['Special Savings', 'Special Saving'])
  const month = pickText(row, ['Month', 'Month Joined']) || formatPeriodLabel(selectedPeriod)
  const monthlySaving = pickNumber(row, ['Thrift Savings', 'Monthly Saving'])
  const specialSaving = pickNumber(row, ['Special Savings', 'Special Saving'])
  const loan = pickNumber(row, ['Loan', 'Loan Originated'])
  const managementFee = pickNumber(row, ['Management Fee', 'Maintenance Fee'])
  const commodity = pickNumber(row, ['Commodity', 'Commodity Requests', 'Comodity'])
  const monthlyFee = pickNumber(row, ['Monthly Fee', 'Charges'])
  const formFee = pickNumber(row, ['Form Fee', 'New Member Fee'])
  const total =
    pickNumber(row, ['Total', 'Amount']) ||
    monthlySaving + specialSaving + loan + managementFee + commodity + monthlyFee + formFee

  return {
    'Employee No.': staffId,
    'Employee Name': name,
    Amount: amount,
    Month: month,
    'Monthly Saving': monthlySaving,
    'Special Saving': specialSaving,
    Loan: loan,
    'Management Fee': managementFee,
    Commodity: commodity,
    'Monthly Fee': monthlyFee,
    'Form Fee': formFee,
    Total: total,
  }
}

function buildAbanoFromLiveRow(row: VoucherRow, selectedPeriod: string): Record<string, unknown> {
  const amount = row.monthlySavings + row.specialSavings

  return {
    'Employee No.': row.staffId || '-',
    'Employee Name': row.name || '-',
    Amount: amount,
    Month: formatPeriodLabel(selectedPeriod),
    'Monthly Saving': row.monthlySavings,
    'Special Saving': row.specialSavings,
    Loan: row.loanAmount,
    'Management Fee': row.managementFee ?? 0,
    Commodity: row.commodityAmount,
    'Monthly Fee': row.monthlyCharges,
    'Form Fee': row.newMemberFee,
    Total: row.totalSavings,
  }
}

function toNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const cleaned = String(value ?? '')
    .replace(/,/g, '')
    .replace(/\s+/g, '')
    .trim()

  if (!cleaned) return 0
  const parsed = Number(cleaned)
  return Number.isFinite(parsed) ? parsed : 0
}

function toSnapshotRows(value: unknown): UploadedSnapshotRow[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (item): item is UploadedSnapshotRow =>
      Boolean(item) && typeof item === 'object' && !Array.isArray(item)
  )
}

function formatPeriodLabel(period: string): string {
  const match = period.trim().match(/^(20\d{2})-(0?[1-9]|1[0-2])$/)
  if (!match) return period

  const year = Number(match[1])
  const month = Number(match[2])
  if (!Number.isFinite(year) || !Number.isFinite(month)) return period

  return new Date(year, month - 1, 1).toLocaleDateString('en-NG', {
    month: 'short',
    year: 'numeric',
  })
}

function validPeriod(period?: string): period is string {
  return typeof period === 'string' && /^20\d\d-(0[1-9]|1[0-2])$/.test(period)
}

function ledgerRow(values: UploadedSnapshotRow, period: string, index: number, isNew: boolean): LedgerRow {
  const staffId = toText(values['Employee No.'])
  return {
    key: [period, staffId, index].join('-'),
    staffId,
    name: toText(values['Employee Name']),
    memberType: isNew ? 'NEW' : 'OLD',
    amounts: {
      thrift: toNumber(values['Monthly Saving']), special: toNumber(values['Special Saving']),
      loan: toNumber(values.Loan), commodity: toNumber(values.Commodity),
      monthlyFee: toNumber(values['Monthly Fee']), formFee: toNumber(values['Form Fee']),
      managementFee: toNumber(values['Management Fee']), total: toNumber(values.Total),
    },
    cells: ABANO_COLUMNS.map(column => {
      const value = values[column]
      return typeof value === 'number' ? (value ? formatCurrency(value) : '') : toText(value)
    }),
  }
}

// Both views use exactly the same source rules. A saved row wins over later plan changes.
async function readLedger(period: string, current: string, latest?: string) {
  const snapshot = await prisma.memberDataMonth.findUnique({ where: { period }, select: { rows: true } })
  const live = period >= current || (!snapshot && !!latest && period > latest)
  const dataset = live ? await getCurrentMemberLiveDataset(period) : await buildVoucherDataset(period)
  const rows = toSnapshotRows(snapshot?.rows).map((raw, i) => {
    const values = buildAbanoFromSnapshotRow(raw, period)
    return ledgerRow(values, period, i, toNumber(values['Form Fee']) > 0 || toText(raw['Member Type']).toUpperCase() === 'NEW')
  })
  if (!snapshot || live || dataset.posted) {
    const saved = new Set(rows.map(row => normalizeMemberDataStaffId(row.staffId)))
    for (const row of dataset.rows) {
      if (!saved.has(normalizeMemberDataStaffId(row.staffId))) {
        rows.push(ledgerRow(buildAbanoFromLiveRow(row, period), period, rows.length, row.memberType === 'NEW'))
      }
    }
  }
  const unscheduled = 'unscheduledMembers' in dataset ? dataset.unscheduledMembers as UnscheduledMember[] : []
  const status = ledgerStatus(period, current, !!dataset.posted, !!snapshot)
  return { rows, unscheduled, status }
}

export default async function MemberDataPage({ searchParams }: { searchParams?: Promise<SearchParams> }) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) redirect('/login')
  const actor = { id: session.user.id, role: session.user.role }
  if (!(await canAccessWithPrivileges(actor, PRIVILEGE_CODES.VIEW_MEMBER_DATA))) redirect('/dashboard')

  const params = await searchParams
  const current = resolveVoucherPeriod().period
  const period = validPeriod(params?.period) ? params.period : current
  const [months, posted, scheduled, canEdit, canImport, canViewFinance] = await Promise.all([
    prisma.memberDataMonth.findMany({ orderBy: { period: 'asc' }, select: { period: true } }),
    prisma.payrollCycle.findMany({ where: { status: 'POSTED' }, select: { period: true } }),
    prisma.savingsChangeRequest.findMany({
      where: { status: 'APPROVED', effectivePeriod: { gt: current } },
      select: { effectivePeriod: true }, distinct: ['effectivePeriod'],
    }),
    canAccessWithPrivileges(actor, PRIVILEGE_CODES.EDIT_MEMBERS),
    canAccessWithPrivileges(actor, PRIVILEGE_CODES.IMPORT_MEMBERS),
    canAccessWithPrivileges(actor, PRIVILEGE_CODES.VIEW_FINANCE),
  ])
  const latest = months.at(-1)?.period
  const available = new Set([current, period, ...months.map(m => m.period), ...posted.map(m => m.period)])
  if (validPeriod(latest)) {
    const date = new Date(latest + '-01T00:00:00Z')
    while (date.toISOString().slice(0, 7) < current) {
      date.setUTCMonth(date.getUTCMonth() + 1)
      available.add(date.toISOString().slice(0, 7))
    }
  }
  for (const { effectivePeriod } of scheduled) if (effectivePeriod) available.add(effectivePeriod)
  const options = [...available].filter(validPeriod).sort().map(value => ({
    period: value,
    label: new Date(value + '-01T00:00:00Z').toLocaleString('en-NG', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
  }))
  const compare = validPeriod(params?.compare) && available.has(params.compare) && params.compare < period
    ? params.compare : undefined
  const [ledger, previous] = await Promise.all([
    readLedger(period, current, latest),
    compare ? readLedger(compare, current, latest) : null,
  ])
  if (canEdit && ledger.rows.length) {
    const profiles = await prisma.user.findMany({
      where: { role: 'MEMBER', staffId: { in: ledger.rows.map(row => row.staffId) } },
      select: { staffId: true, id: true },
    })
    const byId = new Map(profiles.map(profile => [profile.staffId, profile.id]))
    for (const row of ledger.rows) row.profileId = byId.get(row.staffId)
  }

  return (
    <div className="admin-page ledger-page">
      <header className="admin-heading">
        <h1>{compare ? 'Compare months' : 'Member data'}</h1>
        <PeriodPicker options={options} value={period} status={ledger.status}
          compare={compare} previousStatus={previous?.status} />
      </header>
      <LedgerTable key={period + (compare || '')} columns={[...ABANO_COLUMNS]} rows={ledger.rows}
        period={formatPeriodLabel(period)} memberCount={ledger.rows.length + ledger.unscheduled.length}
        previous={previous && compare ? { period: formatPeriodLabel(compare), rows: previous.rows } : undefined}
      />
      {!compare && <UnscheduledMembers members={ledger.unscheduled} canEdit={canEdit} />}
      {!compare && (canImport || (canEdit && canViewFinance)) && (
        <nav className="admin-related" aria-label="Member data actions">
          {canEdit && canViewFinance && <Link href="/dashboard/member-data/reconcile">Reconcile savings</Link>}
          {canImport && <Link href="/dashboard/import-members">Import workbook</Link>}
        </nav>
      )}
    </div>
  )
}
