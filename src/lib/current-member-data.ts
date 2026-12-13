import { normalizeStaffId as normalizeMemberDataStaffId } from '@/lib/staff-id'
import { prisma } from '@/lib/prisma'
import { firstDeductionVoucherSelection, scheduledFirstDeductionPeriod } from '@/lib/member-deduction-schedule'
import { getPayrollSettlementPeriod, getReconciledPayrollRepayments } from '@/lib/payroll-reconciliation'
import { calculateMemberFees } from '@/lib/member-fees'
import { getApprovedSavingsPlans } from '@/lib/contribution-plans'
import {
  buildVoucherDataset,
  computeVoucherTotals,
  buildLiveVoucherRow,
  firstDeductionPeriod,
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

export async function getCurrentMemberReportDataset(periodInput?: string): Promise<VoucherDataset> {
  const { period } = resolveVoucherPeriod(periodInput)
  const currentPeriod = resolveVoucherPeriod().period

  if (period >= currentPeriod) {
    return getCurrentMemberLiveDataset(period)
  }

  return buildVoucherDataset(period)
}

export { normalizeMemberDataStaffId }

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
  const latestMonth = await prisma.memberDataMonth.findFirst({
    where: { period: { lte: period } },
    orderBy: { period: 'desc' },
    select: { period: true },
  })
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
  })

  const plans = await getApprovedSavingsPlans(period, storedMembers.map(member => member.id), latestMonth?.period)
  const reconciledLoans = await prisma.loan.findMany({
    where: {
      userId: { in: storedMembers.map(member => member.id) },
      status: 'COMPLETED',
      applicationData: { path: ['payrollReconciliation', 'version'], equals: 1 },
      user: { loans: { none: { status: 'APPROVED', balance: { gt: 0 } } } },
    },
    select: { userId: true, applicationData: true, repayments: { select: { amount: true, date: true } } },
  })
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
    if (latestMonth?.period === period) return effectiveRow
    const loans = reconciledByStaffId.get(normalizeMemberDataStaffId(row.staffId)) || []
    const repayments = getReconciledPayrollRepayments(loans)
    if (repayments.has(period)) return { ...effectiveRow, loanAmount: repayments.get(period) as number }
    const settledPeriod = loans.map(loan => getPayrollSettlementPeriod(loan.applicationData)).filter(Boolean).sort().pop()
    return settledPeriod && period > settledPeriod ? { ...effectiveRow, loanAmount: 0 } : effectiveRow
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
    .filter((member) => firstDeductionPeriod(member) <= period)
    .map((member, index) => buildLiveVoucherRow({
      ...member, staffId: member.staffId?.trim() || null, name: member.name?.trim() || null,
    }, baseRows.length + index + 1, period))

  const rows = [...effectiveBaseRows, ...newMembers]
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
      firstReportPeriod: firstDeductionPeriod(member),
      reason: !member.voucherEnabled ? 'VOUCHER_DISABLED'
        : firstDeductionPeriod(member) > period
          ? 'NEXT_PERIOD'
        : plans.get(member.id)?.contributionsStopped && (member.monthlyContribution || 0) <= 0 && (member.specialContribution || 0) <= 0
          ? 'CONTRIBUTIONS_STOPPED'
        : (member.monthlyContribution || 0) <= 0 && (member.specialContribution || 0) <= 0
          ? 'SAVINGS_NOT_SET' : 'NEXT_PERIOD',
    }))
  const totals = computeVoucherTotals(rows)

  return {
    period,
    start,
    end,
    rows,
    totals,
    unscheduledMembers,
  }
}
