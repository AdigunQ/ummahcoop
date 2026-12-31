import { money, moneyView } from '@/lib/money'
import { prisma } from '@/lib/prisma'
import { firstDeductionVoucherSelection, scheduledFirstDeductionPeriod, scheduledFirstDeductionFormFee } from '@/lib/member-deduction-schedule'
import { resolveContributionPlans } from '@/lib/contribution-plans'
import { savingsPeriod } from '@/lib/savings-change-policy'
import {
  calculateMemberFees,
  MEMBER_MONTHLY_CHARGE as VOUCHER_MONTHLY_CHARGE,
  MEMBER_FORM_FEE as VOUCHER_NEW_MEMBER_FEE,
} from '@/lib/member-fees'

export const VOUCHER_TITLE = 'LIST OF NAIA MULTIPUPOSE COOPERATIVES MEMBERS'
export const VOUCHER_CUTOFF_DAY = 10

const MONTH_NAME_TO_INDEX: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
}

export type VoucherRow = {
  serial: number
  staffId: string
  name: string
  monthlySavings: number
  specialSavings: number
  monthlyCharges: number
  newMemberFee: number
  memberFee: number
  totalSavings: number
  memberType: 'NEW' | 'OLD'
  managementFee?: number
  loanAmount: number
  commodityAmount: number
}

export type VoucherDataset = {
  period: string
  posted?: boolean
  start: Date
  end: Date
  rows: VoucherRow[]
  totals: {
    monthlySavings: number
    specialSavings: number
    fees: number
    totalSavings: number
    newMembers: number
    oldMembers: number
  }
}

type SnapshotRow = {
  [key: string]: unknown
}

export function resolveVoucherPeriod(periodInput?: string) {
  const fallback = savingsPeriod()
  const value = (periodInput || '').trim()
  const valid = /^\d{4}-\d{2}$/.test(value)
  const [year, month] = (valid ? value : fallback)
    .split('-')
    .map(Number)

  const start = new Date(year, month - 1, 1)
  const end = new Date(year, month, 1)
  const period = `${year}-${String(month).padStart(2, '0')}`

  return { period, start, end }
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function toNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const cleaned = String(value ?? '').replace(/,/g, '').replace(/\s+/g, '').trim()
  if (!cleaned) return 0
  const parsed = Number(cleaned)
  return Number.isFinite(parsed) ? parsed : 0
}

function toSnapshotRows(value: unknown): SnapshotRow[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is SnapshotRow => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
}

function toText(value: unknown): string {
  return String(value ?? '').trim()
}

function pickText(row: SnapshotRow, keys: string[]): string {
  for (const key of keys) {
    const value = toText(row[key])
    if (value) return value
  }
  return ''
}

function pickNumber(row: SnapshotRow, keys: string[]): number {
  for (const key of keys) {
    const value = row[key]
    if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) continue
    const parsed = toNumber(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return 0
}

function comparePeriods(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

function normalizePeriodLike(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.valueOf())) {
    return `${value.getUTCFullYear()}-${pad2(value.getUTCMonth() + 1)}`
  }

  if (typeof value === 'number' && Number.isFinite(value) && value > 30000) {
    const utcDays = Math.floor(value - 25569)
    const date = new Date(utcDays * 86400 * 1000)
    if (!Number.isNaN(date.valueOf())) {
      return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}`
    }
  }

  const raw = String(value ?? '').trim()
  if (!raw) return null

  const compact = raw.replace(/\s+/g, ' ')

  const monthYearMatch = compact.match(
    /^(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s*[-/ ]\s*(20\d{2})$/i
  )
  if (monthYearMatch) {
    const token = monthYearMatch[1].toLowerCase()
    const year = Number(monthYearMatch[2])
    const month = MONTH_NAME_TO_INDEX[token]
    if (month && Number.isFinite(year)) {
      return `${year}-${pad2(month)}`
    }
  }

  const yearMonthMatch = compact.match(/^(20\d{2})\s*[-/ ]\s*(0?[1-9]|1[0-2])(?:\s*[-/ ]\s*\d{1,2})?$/)
  if (yearMonthMatch) {
    const year = Number(yearMonthMatch[1])
    const month = Number(yearMonthMatch[2])
    if (Number.isFinite(year) && Number.isFinite(month)) {
      return `${year}-${pad2(month)}`
    }
  }

  const parsed = new Date(raw)
  if (!Number.isNaN(parsed.valueOf())) {
    return `${parsed.getUTCFullYear()}-${pad2(parsed.getUTCMonth() + 1)}`
  }

  return null
}

export function firstVoucherPeriodForCreatedAt(createdAt: Date): string {
  let year = createdAt.getUTCFullYear()
  let monthIndex = createdAt.getUTCMonth() // 0-11
  const day = createdAt.getUTCDate()

  // Registrations after the monthly cutoff enter the next month's voucher.
  if (day > VOUCHER_CUTOFF_DAY) {
    monthIndex += 1
    if (monthIndex >= 12) {
      monthIndex = 0
      year += 1
    }
  }

  return `${year}-${pad2(monthIndex + 1)}`
}

export function isIncludedInVoucherPeriod(createdAt: Date, voucherPeriod: string): boolean {
  return firstVoucherPeriodForCreatedAt(createdAt) <= voucherPeriod
}

export function computeTotals(rows: VoucherRow[]) {
  return rows.reduce(
    (acc, row) => {
      acc.monthlySavings += row.monthlySavings
      acc.specialSavings += row.specialSavings
      acc.fees += row.memberFee
      acc.totalSavings = money(acc.totalSavings).plus(row.totalSavings).toNumber()
      if (row.memberType === 'NEW') acc.newMembers += 1
      else acc.oldMembers += 1
      return acc
    },
    { monthlySavings: 0, specialSavings: 0, fees: 0, totalSavings: 0, newMembers: 0, oldMembers: 0 }
  )
}

type VoucherSourceRow = {
  serial: number
  staffId: string
  name: string
  monthlySavings: number
  specialSavings: number
  joinedPeriod: string | null
  rawCharges: number
  rawNewMemberFee: number
  rawTotal: number
  rawMemberType: string
  managementFee?: number
  rawLoan: number
  rawCommodity: number
  hasMonthJoined: boolean
  preserveRecordedFees?: boolean
  firstFormFee?: number | null
}

function buildVoucherRow(source: VoucherSourceRow, period: string): VoucherRow | null {
  const hasJoinMetadata = Boolean(source.hasMonthJoined)
  const hasJoinedPeriod = hasJoinMetadata && Boolean(source.joinedPeriod)

  if (hasJoinedPeriod && comparePeriods(source.joinedPeriod as string, period) > 0) {
    return null
  }

  const isNew = source.firstFormFee !== 0 && (hasJoinedPeriod ? comparePeriods(source.joinedPeriod as string, period) === 0 : source.rawMemberType === 'NEW' || source.rawNewMemberFee >= VOUCHER_NEW_MEMBER_FEE)

  if (source.preserveRecordedFees || !hasJoinMetadata) {
    const monthlyCharges = source.rawCharges
    const newMemberFee = source.rawNewMemberFee
    const memberFee = monthlyCharges + newMemberFee
    const totalSavings = source.rawTotal > 0 ? source.rawTotal : source.monthlySavings + source.specialSavings + memberFee + source.rawLoan + source.rawCommodity + (source.managementFee ?? 0)

    return {
      serial: source.serial,
      staffId: source.staffId,
      name: source.name,
      monthlySavings: source.monthlySavings,
      specialSavings: source.specialSavings,
      monthlyCharges,
      newMemberFee,
      memberFee,
      totalSavings,
      memberType: isNew ? 'NEW' : 'OLD',
      managementFee: source.managementFee ?? 0,
      loanAmount: source.rawLoan,
      commodityAmount: source.rawCommodity,
    }
  }

  const { monthlyCharges, newMemberFee, memberFee } = calculateMemberFees(isNew)
  const totalSavings = source.monthlySavings + source.specialSavings + memberFee

  return {
    serial: source.serial,
    staffId: source.staffId,
    name: source.name,
    monthlySavings: source.monthlySavings,
    specialSavings: source.specialSavings,
    monthlyCharges,
    newMemberFee,
    memberFee,
    totalSavings,
    memberType: isNew ? 'NEW' : 'OLD',
    loanAmount: source.rawLoan,
    commodityAmount: source.rawCommodity,
  }
}

function buildRowsFromSnapshot(snapshotRows: SnapshotRow[], period: string): VoucherRow[] {
  return snapshotRows
    .map((row, index) => {
      const monthJoined = pickText(row, ['Month Joined'])
      return buildVoucherRow(
        {
          serial: toNumber(row['S/N']) > 0 ? toNumber(row['S/N']) : index + 1,
          staffId: pickText(row, ['Staff ID', 'Employee No.']) || 'N/A',
          name: pickText(row, ['Name', 'Employee Name']) || 'Unnamed Member',
          monthlySavings: pickNumber(row, ['Thrift Savings', 'Monthly Saving']),
          specialSavings: pickNumber(row, ['Special Savings', 'Special Saving']),
          joinedPeriod: monthJoined ? normalizePeriodLike(monthJoined) : null,
          rawCharges: pickNumber(row, ['Charges', 'Monthly Fee']),
          rawNewMemberFee: pickNumber(row, ['New Member Fee', 'Form Fee']),
          rawTotal: pickNumber(row, ['Total', 'Amount']),
          rawMemberType: pickText(row, ['Member Type']).toUpperCase(),
          managementFee: pickNumber(row, ['Management Fee', 'Maintenance Fee']),
          rawLoan: pickNumber(row, ['Loan', 'Loan Originated']),
          rawCommodity: pickNumber(row, ['Commodity', 'Commodity Requests', 'Comodity']),
          hasMonthJoined: Boolean(monthJoined),
          // Saved ledger fees must not change when the current registration policy changes.
          preserveRecordedFees: true,
        },
        period
      )
    })
    .filter((row): row is VoucherRow => Boolean(row))
}

// A closed payroll run is evidence, even when the member has since changed
// their plan or left. Never rebuild a posted voucher from current defaults.
export async function getPostedVoucher(period: string): Promise<VoucherDataset | null> {
  const cycle = await prisma.payrollCycle.findUnique({
    where: { period, status: 'POSTED' },
    select: { lines: { where: { status: 'POSTED' }, select: {
      userId: true, lineType: true, actualAmount: true, user: { select: { name: true, staffId: true } },
    } } },
  })
  if (!cycle) return null
  const sheet = await prisma.memberDataMonth.findUnique({ where: { period }, select: { rows: true } })
  const rows = buildRowsFromSnapshot(toSnapshotRows(sheet?.rows), period)
  const saved = new Set(rows.map(row => row.staffId.replace(/\s/g, '').toUpperCase()))
  const additional = new Map<string, VoucherRow>()
  for (const line of cycle.lines) {
    if (line.actualAmount == null) throw new Error('Posted payroll line missing the actual deduction.')
    const staffId = line.user.staffId || ''
    if (saved.has(staffId.replace(/\s/g, '').toUpperCase())) continue
    const row: VoucherRow = additional.get(line.userId) ?? {
      serial: rows.length + additional.size + 1, staffId, name: line.user.name ?? 'Unnamed member',
      monthlySavings: 0, specialSavings: 0, monthlyCharges: 0, newMemberFee: 0, loanAmount: 0,
      managementFee: 0, commodityAmount: 0, memberFee: 0, totalSavings: 0, memberType: 'OLD',
    }
    const field = ({
      SAVINGS: 'monthlySavings', SPECIAL_SAVINGS: 'specialSavings', MONTHLY_FEE: 'monthlyCharges',
      FORM_FEE: 'newMemberFee', LOAN_REPAYMENT: 'loanAmount', COMMODITY_REPAYMENT: 'commodityAmount',
    } as const)[line.lineType]
    row[field] = money(row[field]).plus(line.actualAmount).toNumber()
    row.totalSavings = money(row.totalSavings).plus(line.actualAmount).toNumber()
    row.memberFee = row.monthlyCharges + row.newMemberFee
    if (row.newMemberFee) row.memberType = 'NEW'
    additional.set(line.userId, row)
  }
  rows.push(...Array.from(additional.values()).sort((a, b) => a.staffId.localeCompare(b.staffId)))
  return { ...resolveVoucherPeriod(period), posted: true, rows, totals: computeTotals(rows) }
}

export async function buildVoucherDataset(periodInput?: string): Promise<VoucherDataset> {
  const { period, start, end } = resolveVoucherPeriod(periodInput)

  const posted = await getPostedVoucher(period)
  if (posted) return posted
  const uploadedMonth = await prisma.memberDataMonth.findUnique({
    where: { period },
    select: { rows: true },
  })

  const snapshotRows = uploadedMonth ? toSnapshotRows(uploadedMonth.rows) : []
  if (snapshotRows.length > 0) {
    const rows = buildRowsFromSnapshot(snapshotRows, period)
    return {
      period,
      start,
      end,
      rows,
      totals: computeTotals(rows),
    }
  }

  const storedMembers = await prisma.user.findMany({
    where: {
      role: 'MEMBER',
      status: 'ACTIVE',
      voucherEnabled: true,
    },
    select: {
      id: true,
      name: true,
      staffId: true,
      monthlyContribution: true,
      specialContribution: true,
      createdAt: true,
      vouchers: firstDeductionVoucherSelection,
    },
    orderBy: [{ staffId: 'asc' }, { name: 'asc' }],
  }).then(moneyView)
  const members = (await resolveContributionPlans(storedMembers, period))
    .filter(member => (member.monthlyContribution || 0) > 0 || (member.specialContribution || 0) > 0)

  const rows: VoucherRow[] = members
    .map((member, index) =>
      buildVoucherRow(
        {
          serial: index + 1,
          staffId: member.staffId || 'N/A',
          name: member.name || 'Unnamed Member',
          monthlySavings: member.monthlyContribution || 0,
          specialSavings: member.specialContribution || 0,
          joinedPeriod: scheduledFirstDeductionPeriod(member) ?? firstVoucherPeriodForCreatedAt(member.createdAt),
          firstFormFee: scheduledFirstDeductionFormFee(member),
          rawCharges: VOUCHER_MONTHLY_CHARGE,
          rawNewMemberFee: 0,
          rawTotal: 0,
          rawMemberType: 'OLD',
          rawLoan: 0,
          rawCommodity: 0,
          hasMonthJoined: true,
        },
        period
      )
    )
    .filter((row): row is VoucherRow => Boolean(row))

  return { period, start, end, rows, totals: computeTotals(rows) }
}

function escapeCsv(value: string | number): string {
  const raw = String(value ?? '')
  if (/[",\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`
  }
  return raw
}

export function buildVoucherCsv(dataset: VoucherDataset): string {
  const lines = [
    ['', '', VOUCHER_TITLE, ''],
    ['S/N', 'Staff ID', 'Name', 'Thrift Savings'],
    ...dataset.rows.map((row) => [row.serial, row.staffId, row.name, row.totalSavings]),
  ]

  return lines
    .map((row) => row.map((cell) => escapeCsv(cell)).join(','))
    .join('\n')
}
