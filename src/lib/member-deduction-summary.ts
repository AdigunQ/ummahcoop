import type { UnscheduledMember } from '@/lib/current-member-data'

export function memberDeductionSummary(
  included: number,
  members: Pick<UnscheduledMember, 'reason'>[]
): string {
  const labels: Record<UnscheduledMember['reason'], string> = {
    CONTRIBUTIONS_STOPPED: 'stopped contributing',
    SAVINGS_NOT_SET: 'awaiting savings setup',
    NEXT_PERIOD: 'starting in a later month',
    VOUCHER_DISABLED: 'excluded from vouchers',
  }
  const parts = [`${included} included in deductions`]
  for (const reason of Object.keys(labels) as UnscheduledMember['reason'][]) {
    const count = members.filter(member => member.reason === reason).length
    if (count) parts.push(`${count} ${labels[reason]}`)
  }
  return parts.join(' / ')
}
