import { excelSerialToUtcDate } from '@/lib/workbook'
import { MONTH_NAME_TO_INDEX } from '@/lib/month-names'
import { prisma } from '@/lib/prisma'
import { firstDeductionVoucherSelection, scheduledFirstDeductionPeriod, scheduledFirstDeductionFormFee } from '@/lib/member-deduction-schedule'
import { resolveContributionPlans } from '@/lib/contribution-plans'
import { savingsPeriod } from '@/lib/savings-change-policy'
import { calculateMemberFees, MEMBER_FORM_FEE } from '@/lib/member-fees'

export const VOUCHER_CUTOFF_DAY = 10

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
  loanAmount: number
  commodityAmount: number
}

export type VoucherDataset = {
  period: string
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

function normalizePeriodLike(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.valueOf())) {
    return `${value.getUTCFullYear()}-${pad2(value.getUTCMonth() + 1)}`
  }

  if (typeof value === 'number' && Number.isFinite(value) && value > 30000) {
    const date = excelSerialToUtcDate(value)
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

export function computeVoucherTotals(rows: VoucherRow[]) {
  return rows.reduce(
    (acc, row) => {
      acc.monthlySavings += row.monthlySavings
      acc.specialSavings += row.specialSavings
      acc.fees += row.memberFee
      acc.totalSavings += row.totalSavings
      if (row.memberType === 'NEW') acc.newMembers += 1
      else acc.oldMembers += 1
      return acc
    },
    { monthlySavings: 0, specialSavings: 0, fees: 0, totalSavings: 0, newMembers: 0, oldMembers: 0 }
  )
}

type VoucherMember = {
  name: string | null
  staffId: string | null
  monthlyContribution: number | null
  specialContribution: number | null
  createdAt: Date
  vouchers?: Array<{ effectiveStartDate: Date; notes?: string | null }>
}

export function firstDeductionPeriod(member: VoucherMember) {
  return scheduledFirstDeductionPeriod(member) ?? firstVoucherPeriodForCreatedAt(member.createdAt)
}

export function buildLiveVoucherRow(member: VoucherMember, serial: number, period: string): VoucherRow {
  const isNew = firstDeductionPeriod(member) === period && scheduledFirstDeductionFormFee(member) !== 0
  const monthlySavings = member.monthlyContribution || 0
  const specialSavings = member.specialContribution || 0
  const fees = calculateMemberFees(isNew)

  return {
    serial,
    staffId: member.staffId || 'N/A',
    name: member.name || 'Unnamed Member',
    monthlySavings,
    specialSavings,
    ...fees,
    totalSavings: monthlySavings + specialSavings + fees.memberFee,
    memberType: isNew ? 'NEW' : 'OLD',
    loanAmount: 0,
    commodityAmount: 0,
  }
}

// Saved deductions preserve historical fees, even when the current policy differs.
function buildRowsFromSnapshot(snapshotRows: SnapshotRow[], period: string): VoucherRow[] {
  const rows: VoucherRow[] = []
  snapshotRows.forEach((row, index) => {
    const joined = normalizePeriodLike(pickText(row, ['Month Joined']))
    if (joined && joined > period) return

    const serial = toNumber(row['S/N'])
    const monthlySavings = pickNumber(row, ['Thrift Savings', 'Monthly Saving'])
    const specialSavings = pickNumber(row, ['Special Savings', 'Special Saving'])
    const monthlyCharges = pickNumber(row, ['Charges', 'Monthly Fee'])
    const newMemberFee = pickNumber(row, ['New Member Fee', 'Form Fee'])
    const memberFee = monthlyCharges + newMemberFee
    const total = pickNumber(row, ['Total', 'Amount'])
    const isNew = joined
      ? joined === period
      : pickText(row, ['Member Type']).toUpperCase() === 'NEW' || newMemberFee >= MEMBER_FORM_FEE

    rows.push({
      serial: serial > 0 ? serial : index + 1,
      staffId: pickText(row, ['Staff ID', 'Employee No.']) || 'N/A',
      name: pickText(row, ['Name', 'Employee Name']) || 'Unnamed Member',
      monthlySavings,
      specialSavings,
      monthlyCharges,
      newMemberFee,
      memberFee,
      totalSavings: total > 0 ? total : monthlySavings + specialSavings + memberFee,
      memberType: isNew ? 'NEW' : 'OLD',
      loanAmount: pickNumber(row, ['Loan', 'Loan Originated']),
      commodityAmount: pickNumber(row, ['Commodity', 'Commodity Requests', 'Comodity']),
    })
  })
  return rows
}

export async function buildVoucherDataset(periodInput?: string): Promise<VoucherDataset> {
  const { period, start, end } = resolveVoucherPeriod(periodInput)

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
      totals: computeVoucherTotals(rows),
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
  })
  const members = (await resolveContributionPlans(storedMembers, period))
    .filter(member => (member.monthlyContribution || 0) > 0 || (member.specialContribution || 0) > 0)

  const rows: VoucherRow[] = []
  members.forEach((member, index) => {
    if (firstDeductionPeriod(member) <= period) {
      rows.push(buildLiveVoucherRow(member, index + 1, period))
    }
  })

  return { period, start, end, rows, totals: computeVoucherTotals(rows) }
}
