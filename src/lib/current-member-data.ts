import { buildDraftLines } from './payroll'
import { money, moneyView } from '@/lib/money'
import { prisma } from '@/lib/prisma'
import { firstDeductionVoucherSelection, scheduledFirstDeductionPeriod, scheduledFirstDeductionFormFee } from '@/lib/member-deduction-schedule'
import { getReconciledPayrollRepayments } from '@/lib/payroll-reconciliation'
import { calculateMemberFees } from '@/lib/member-fees'
import { getApprovedSavingsPlans, specialForPeriod } from '@/lib/contribution-plans'
import {
  buildVoucherDataset, computeTotals, getPostedVoucher,
  firstVoucherPeriodForCreatedAt,
  resolveVoucherPeriod,
  type VoucherDataset,
  type VoucherRow,
} from '@/lib/vouchers'

export type UnscheduledMember = {
  id: string
  staffId: string | null
  name: string | null
  monthlyContribution: number
  specialContribution: number
  firstReportPeriod: string
  reason: 'SAVINGS_NOT_SET' | 'VOUCHER_DISABLED' | 'NEXT_PERIOD' | 'CONTRIBUTIONS_STOPPED'
}

export type CurrentMemberDataset = VoucherDataset & { unscheduledMembers: UnscheduledMember[] }

export async function getLatestMemberDataMonth(period?: string) {
  return prisma.memberDataMonth.findFirst({
    where: period ? { period: { lte: period } } : undefined,
    orderBy: { period: 'desc' },
    select: {
      period: true,
      label: true,
      rowCount: true,
      uploadedAt: true,
    },
  })
}

export async function getCurrentMemberSnapshot() {
  const latestMonth = await getLatestMemberDataMonth()
  const dataset = await buildVoucherDataset(latestMonth?.period ?? resolveVoucherPeriod().period)

  return {
    latestMonth,
    dataset,
  }
}

export async function getCurrentMemberDataset() {
  const snapshot = await getCurrentMemberSnapshot()
  return snapshot.dataset
}

export async function getCurrentMemberReportDataset(periodInput?: string): Promise<VoucherDataset> {
  const { period } = resolveVoucherPeriod(periodInput)
  const currentPeriod = resolveVoucherPeriod().period

  if (period >= currentPeriod) {
    return getCurrentMemberLiveDataset(period)
  }

  return buildVoucherDataset(period)
}

export function normalizeMemberDataStaffId(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, '').toUpperCase()
}

function buildCurrentLiveRow(
  member: {
    name: string | null
    staffId: string | null
    monthlyContribution: number | null
    specialContribution: number | null
    createdAt: Date
    vouchers?: Array<{ effectiveStartDate: Date; notes?: string | null }>
  },
  serial: number,
  period: string
): VoucherRow {
  const joinedPeriod = scheduledFirstDeductionPeriod(member) ?? firstVoucherPeriodForCreatedAt(member.createdAt)
  const isNew = joinedPeriod === period && scheduledFirstDeductionFormFee(member) !== 0
  const monthlySavings = member.monthlyContribution || 0
  const specialSavings = member.specialContribution || 0
  const { monthlyCharges, newMemberFee, memberFee } = calculateMemberFees(isNew)
  const totalSavings = monthlySavings + specialSavings + memberFee

  return {
    serial,
    staffId: member.staffId?.trim() || 'N/A',
    name: member.name?.trim() || 'Unnamed Member',
    monthlySavings,
    specialSavings,
    monthlyCharges,
    newMemberFee,
    memberFee,
    totalSavings,
    memberType: isNew ? 'NEW' : 'OLD',
    loanAmount: 0,
    commodityAmount: 0,
  }
}

function rollForwardExistingRow(row: VoucherRow): VoucherRow {
  const monthlySavings = row.monthlySavings || 0
  const specialSavings = row.specialSavings || 0
  const { monthlyCharges, newMemberFee, memberFee } = calculateMemberFees(false)
  const totalSavings = monthlySavings + specialSavings + memberFee

  return {
    ...row,
    monthlyCharges,
    newMemberFee,
    memberFee,
    totalSavings,
    memberType: 'OLD',
  }
}

export async function getCurrentMemberLiveDataset(periodInput?: string): Promise<CurrentMemberDataset> {
  const { period, start, end } = resolveVoucherPeriod(periodInput)
  const posted = await getPostedVoucher(period)
  if (posted) return { ...posted, unscheduledMembers: [] }
  const latestMonth = await getLatestMemberDataMonth(period)
  const baseDataset = latestMonth ? await buildVoucherDataset(latestMonth.period) : null
  const baseRows = !baseDataset ? [] : latestMonth?.period === period
    ? baseDataset.rows
    : baseDataset.rows.map(rollForwardExistingRow)
  const baseKeys = new Set(baseRows.map((row) => normalizeMemberDataStaffId(row.staffId)))

  const storedMembers = await prisma.user.findMany({
    where: {
      role: 'MEMBER',
      status: 'ACTIVE',
    },
    select: {
      id: true,
      name: true,
      staffId: true,
      monthlyContribution: true,
      specialContribution: true,
      createdAt: true,
      voucherEnabled: true,
      vouchers: firstDeductionVoucherSelection,
    },
    orderBy: [{ staffId: 'asc' }, { name: 'asc' }],
  }).then(moneyView)

  const plans = await getApprovedSavingsPlans(period, storedMembers.map(member => member.id), latestMonth?.period)
  const reconciledLoans = await prisma.loan.findMany({
    where: {
      userId: { in: storedMembers.map(member => member.id) },
      status: 'COMPLETED',
      applicationData: { path: ['payrollReconciliation', 'version'], equals: 1 },
      user: { loans: { none: { status: 'APPROVED', balance: { gt: 0 } } } },
    },
    select: { userId: true, applicationData: true, repayments: { select: { amount: true, date: true } } },
  }).then(moneyView)
  const reconciledByStaffId = new Map(storedMembers.map(member => [
    normalizeMemberDataStaffId(member.staffId),
    reconciledLoans.filter(loan => loan.userId === member.id),
  ]))
  const plansByStaffId = new Map(storedMembers.map(member => [normalizeMemberDataStaffId(member.staffId), plans.get(member.id)]))
  const membersByStaffId = new Map(storedMembers.map(member => [normalizeMemberDataStaffId(member.staffId), member]))
  const effectiveBaseRows = baseRows.map(row => {
    const plan = plansByStaffId.get(normalizeMemberDataStaffId(row.staffId))
    const effectiveRow = plan ? { ...row, monthlySavings: plan.requestedThrift, specialSavings: plan.requestedSpecial,
      totalSavings: row.totalSavings - row.monthlySavings - row.specialSavings + plan.requestedThrift + plan.requestedSpecial } : row
    return effectiveRow
  }).filter(row => {
    if (latestMonth?.period === period) return true
    const staffId = normalizeMemberDataStaffId(row.staffId)
    const member = membersByStaffId.get(staffId)
    if (member && !member.voucherEnabled) return false
    const firstPeriod = member ? scheduledFirstDeductionPeriod(member) : null
    if (firstPeriod && period < firstPeriod) return false
    if (!plansByStaffId.get(staffId)) return true
    return row.monthlySavings > 0 || row.specialSavings > 0 || row.loanAmount > 0 || row.commodityAmount > 0
  })
  const members = storedMembers.map(member => {
    const plan = plans.get(member.id)
    return plan ? { ...member, monthlyContribution: plan.requestedThrift, specialContribution: plan.requestedSpecial } : member
  })

  const newMembers = members
    .filter((member) => !baseKeys.has(normalizeMemberDataStaffId(member.staffId)))
    .filter((member) => member.voucherEnabled && ((member.monthlyContribution || 0) > 0 || (member.specialContribution || 0) > 0))
    .filter((member) => (scheduledFirstDeductionPeriod(member) ?? firstVoucherPeriodForCreatedAt(member.createdAt)) <= period)
    .map((member, index) => buildCurrentLiveRow(member, baseRows.length + index + 1, period))

  const lines = await buildDraftLines('', period, prisma)
  const amounts = new Map<string, Map<string, number>>()
  for (const line of lines) {
    const fields = amounts.get(line.userId) ?? new Map<string, number>()
    fields.set(line.lineType, money(fields.get(line.lineType) ?? 0).plus(line.actualAmount ?? 0).toNumber())
    amounts.set(line.userId, fields)
  }
  const rows = [...effectiveBaseRows, ...newMembers].map(row => {
    const key = normalizeMemberDataStaffId(row.staffId)
    if (latestMonth?.period === period && baseKeys.has(key)) return row
    const member = membersByStaffId.get(key)
    const parts = amounts.get(member?.id || '')
    const monthlySavings = row.monthlySavings
    const election = baseKeys.has(key) ? latestMonth?.period : member?.createdAt.toISOString().slice(0, 7)
    const specialSavings = plansByStaffId.get(key)?.requestedSpecial ?? specialForPeriod(period, election, row.specialSavings)
    const reconciled = getReconciledPayrollRepayments(reconciledByStaffId.get(key) || [])
    const loanAmount = reconciled.get(period) ?? parts?.get('LOAN_REPAYMENT') ?? 0
    const commodityAmount = parts?.get('COMMODITY_REPAYMENT') ?? 0
    const monthlyCharges = monthlySavings || specialSavings ? row.monthlyCharges : 0
    const newMemberFee = parts ? parts.get('FORM_FEE') ?? 0 : row.newMemberFee
    const memberFee = monthlyCharges + newMemberFee
    const totalSavings = money(monthlySavings).plus(specialSavings).plus(memberFee).plus(loanAmount).plus(commodityAmount).toNumber()
    return { ...row, monthlySavings, specialSavings, monthlyCharges, newMemberFee, memberFee, totalSavings,
      loanAmount, commodityAmount, managementFee: 0 }
  }).filter(row => row.totalSavings > 0 || latestMonth?.period === period)
  const displayedKeys = new Set(rows.map((row) => normalizeMemberDataStaffId(row.staffId)))
  // Approval controls membership visibility; payroll eligibility must not hide accounts.
  const unscheduledMembers: UnscheduledMember[] = members
    .filter((member) => member.createdAt.toISOString().slice(0, 7) <= period)
    .filter((member) => !displayedKeys.has(normalizeMemberDataStaffId(member.staffId)))
    .map((member) => ({
      id: member.id,
      staffId: member.staffId,
      name: member.name,
      monthlyContribution: member.monthlyContribution || 0,
      specialContribution: member.specialContribution || 0,
      firstReportPeriod: scheduledFirstDeductionPeriod(member) ?? firstVoucherPeriodForCreatedAt(member.createdAt),
      reason: !member.voucherEnabled ? 'VOUCHER_DISABLED'
        : (scheduledFirstDeductionPeriod(member) ?? firstVoucherPeriodForCreatedAt(member.createdAt)) > period
          ? 'NEXT_PERIOD'
        : plans.get(member.id)?.contributionsStopped && (member.monthlyContribution || 0) <= 0 && (member.specialContribution || 0) <= 0
          ? 'CONTRIBUTIONS_STOPPED'
        : (member.monthlyContribution || 0) <= 0 && (member.specialContribution || 0) <= 0
          ? 'SAVINGS_NOT_SET' : 'NEXT_PERIOD',
    }))
  const totals = computeTotals(rows)

  return {
    period,
    start,
    end,
    rows,
    totals,
    unscheduledMembers,
  }
}

export async function getMemberDataMonths() {
  return prisma.memberDataMonth.findMany({
    orderBy: { period: 'asc' },
    select: {
      period: true,
      label: true,
      rowCount: true,
      uploadedAt: true,
    },
  })
}
