import { savingsPeriod, shiftSavingsPeriod } from './savings-change-policy'
import { scheduledFirstDeductionPeriod } from './member-deduction-schedule'

type Credit = { period: string; amount: number; source: 'Import' | 'Payment' | 'Payroll' | 'Transaction' }
type Entry = { reference: string; type: string; amount: number }

// Only standalone thrift records have these references. Payment and payroll mirrors
// are accounted for by their source tables, never by their booking timestamp.
export function transactionCredits(entries: Entry[], staffId: string | null): Credit[] {
  const credits: Credit[] = []
  const regular = new Map<string, Credit>()
  for (const entry of entries) {
    const ref = entry.reference
    const correction = /^thrift-reconciliation:(\d{4}-\d{2}):[^:]+$/.exec(ref)
    const legacy = /^missing-member:([^:]+):(\d{4}-\d{2}):thrift$/.exec(ref)
    const payroll = /^payroll-reconciliation:([^:]+):(\d{4}-\d{2}):(regular-savings|excess-savings)$/.exec(ref)
    const period = correction?.[1] ?? legacy?.[2] ?? payroll?.[2]
    if (!period) continue
    const excess = payroll?.[3] === 'excess-savings'
    const valid = entry.type === (excess ? 'SAVINGS' : 'CONTRIBUTION')
      && (correction || (legacy || payroll)?.[1] === staffId) && entry.amount > 0
    const amount = valid ? entry.amount : NaN
    if (payroll) {
      // A separately credited overpayment is additive, not a second instalment.
      const key = period + ':' + payroll[3]
      regular.set(key, { period, amount: regular.has(key) ? NaN : amount, source: 'Transaction' })
    } else credits.push({ period, amount, source: 'Transaction' })
  }
  for (const [key, entry] of regular) {
    if (key.endsWith(':regular-savings')) {
      credits.push({ ...entry, amount: entry.amount + (regular.get(entry.period + ':excess-savings')?.amount ?? 0) })
    } else if (!regular.has(entry.period + ':regular-savings')) {
      credits.push({ ...entry, amount: NaN })
    }
  }
  return credits
}

export const standaloneSavings = {
  where: { status: 'COMPLETED', paymentId: null, type: { in: ['CONTRIBUTION', 'SAVINGS'] } },
  select: { reference: true, type: true, amount: true },
} satisfies import('@prisma/client').Prisma.TransactionFindManyArgs
type Member = {
  staffId: string | null
  balance: number
  createdAt: Date
  vouchers: { effectiveStartDate: Date }[]
  payments: { date: Date; amount: number }[]
  transactions?: Entry[]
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
    ...transactionCredits(member.transactions || [], member.staffId),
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
      recorded = Math.round((recorded + entries[0].amount) * 100) / 100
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
    difference: conflicts.length ? null : Math.round((member.balance - recorded) * 100) / 100,
  }
}
