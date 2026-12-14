import { savingsPeriod, shiftSavingsPeriod } from './savings-change-policy'
import { scheduledFirstDeductionPeriod } from './member-deduction-schedule'

type Credit = { period: string; amount: number; source: 'Import' | 'Payment' | 'Payroll' }
type Member = {
  staffId: string | null
  balance: number
  createdAt: Date
  vouchers: { effectiveStartDate: Date }[]
  payments: { date: Date; amount: number }[]
  payrollLines: { cycle: { period: string }; actualAmount: number | null }[]
}

export function indexImportedThrift(months: { period: string; rows: unknown }[]) {
  const index = new Map<string, Credit[]>()
  for (const month of months) {
    if (!Array.isArray(month.rows)) throw new Error('Invalid ledger for ' + month.period)
    for (const row of month.rows) {
      if (!row || typeof row !== 'object') continue
      const key = String(row['Staff ID'] ?? row['Employee No.'] ?? '').replace(/\s/g, '').toUpperCase()
      if (!key) continue
      const value = row['Monthly Saving'] ?? row['Thrift Savings']
      const amount = value == null ? NaN : Number(String(value).replace(/[₦,\s]/g, ''))
      const entries = index.get(key) || []
      entries.push({ period: month.period, amount, source: 'Import' })
      index.set(key, entries)
    }
  }
  return index
}

export function reconcileThrift(member: Member, imports: Credit[], through: string) {
  const credits: Credit[] = [
    ...imports,
    ...member.payments.map(p => ({ period: savingsPeriod(p.date), amount: p.amount, source: 'Payment' as const })),
    ...member.payrollLines.map(l => ({
      period: l.cycle.period, amount: l.actualAmount ?? NaN, source: 'Payroll' as const,
    })),
  ]
  const byMonth = new Map<string, Credit[]>()
  for (const credit of credits) {
    const entries = byMonth.get(credit.period) || []
    entries.push(credit)
    byMonth.set(credit.period, entries)
  }
  const first = credits.filter(c => c.amount > 0).map(c => c.period).sort()[0]
  const start = scheduledFirstDeductionPeriod(member) || first
  const gaps: string[] = []
  const conflicts: string[] = []
  let recorded = 0
  for (const [period, entries] of byMonth) {
    // A payment and a workbook row may document the very same deduction.
    if (entries.length !== 1 || !Number.isFinite(entries[0].amount) || entries[0].amount < 0) {
      conflicts.push(period)
    } else {
      recorded += entries[0].amount
    }
  }
  if (start) {
    for (let p = start; p <= through; p = shiftSavingsPeriod(p)) {
      if (!byMonth.has(p)) gaps.push(p)
    }
  }
  return {
    start, gaps, conflicts, byMonth,
    recorded: conflicts.length ? null : recorded,
    difference: conflicts.length ? null : member.balance - recorded,
  }
}
