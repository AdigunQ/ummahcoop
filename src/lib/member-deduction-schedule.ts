export const FIRST_DEDUCTION_VOUCHER_PREFIX = 'first-deduction:'
export const ADMIN_CONTRIBUTION_PLAN_PREFIX = 'contribution-plan:'

export function administrativeContributionPlan(notes: string | null) {
  let record: Record<string, unknown>
  try {
    record = JSON.parse(notes || '')
  } catch {
    throw new Error('The administrative contribution schedule needs review.')
  }
  if (!record || record.type !== 'ADMIN_CONTRIBUTION_PLAN' || record.version !== 1
    || !Number.isSafeInteger(record.thrift) || !Number.isSafeInteger(record.special)
    || Number(record.thrift) < 0 || Number(record.special) < 0
    || Number(record.thrift) > 100000000 || Number(record.special) > 100000000) {
    throw new Error('The administrative contribution schedule needs review.')
  }
  return {
    requestedThrift: Number(record.thrift),
    requestedSpecial: Number(record.special),
    contributionsStopped: record.stopped === true,
  }
}

export const firstDeductionVoucherSelection = {
  where: { id: { startsWith: FIRST_DEDUCTION_VOUCHER_PREFIX } },
  orderBy: { generatedAt: 'desc' as const },
  take: 1,
  select: { effectiveStartDate: true, notes: true },
}

export function scheduledFirstDeductionPeriod(
  member: { vouchers?: Array<{ effectiveStartDate: Date; notes?: string | null }> }
): string | null {
  const date = member.vouchers?.[0]?.effectiveStartDate
  if (!(date instanceof Date) || Number.isNaN(date.valueOf())) return null
  return date.toISOString().slice(0, 7)
}

export function scheduledFirstDeductionFormFee(
  member: { vouchers?: Array<{ effectiveStartDate: Date; notes?: string | null }> }
): number | null {
  try {
    const record = JSON.parse(member.vouchers?.[0]?.notes || '')
    if (record?.type === 'FIRST_DEDUCTION_SCHEDULE' && record.version === 1
      && (record.formFee === 0 || record.formFee === 1000)) return record.formFee
  } catch {
    // Older schedules use plain-language notes and the standard fee policy.
  }
  return null
}
