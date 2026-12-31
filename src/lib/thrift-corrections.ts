import { moneyView } from '@/lib/money'
import { createHash } from 'node:crypto'
import { prisma } from './prisma'
import { lockContributionPeriod } from './contribution-period-lock'
import { resolveContributionPlans } from './contribution-plans'
import { firstDeductionVoucherSelection, scheduledFirstDeductionPeriod } from './member-deduction-schedule'
import { MEMBER_MONTHLY_CHARGE } from './member-fees'
import { savingsPeriod, shiftSavingsPeriod } from './savings-change-policy'
import { indexImportedThrift, reconcileThrift, standaloneSavings } from './savings-reconciliation'

export const correctionGrants = ['VIEW_FINANCE', 'EDIT_MEMBERS', 'REVIEW_PAYMENTS', 'IMPORT_MEMBERS']
export class CorrectionError extends Error {}

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new CorrectionError(message)
}

const normalizeName = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g)?.sort().join(' ') || ''

// Explicit thrift-only payroll rows. Never derive the thrift split from a mixed deduction.
export function parseCorrections(input: string, current: string) {
  const [header, ...lines] = input.trim().split(/\r?\n/)
  check(header === 'Staff ID\tName\tMonth\tBalance before batch\tGross\tThrift', 'Use the expected tab-separated columns.')
  check(lines.length > 0 && lines.length <= 300, 'Supply 1 to 300 rows.')
  const seen = new Set<string>()
  return lines.map((line, i) => {
    const fields = line.split('\t')
    const [staffId, name, period, balance, gross, thrift] = fields
    const error = 'Check line ' + (i + 2) + ': '
    check(fields.length === 6 && /^\d{6}$/.test(staffId) && normalizeName(name), error + 'invalid member.')
    check(/^20\d\d-(0[1-9]|1[0-2])$/.test(period) && period < current &&
      period >= shiftSavingsPeriod(current, -3), error + 'use one of the last three closed months.')
    check(!seen.has(staffId + period), error + 'duplicate member and month.')
    seen.add(staffId + period)
    check([balance, gross, thrift].every(v => /^\d{1,12}$/.test(v)) && Number(thrift) > 0 &&
      Number(gross) === Number(thrift) + MEMBER_MONTHLY_CHARGE, error + 'not a thrift-only deduction plus the monthly fee.')
    return { staffId, name: normalizeName(name), period, balance: Number(balance), amount: Number(thrift) }
  })
}

export async function runCorrections(actorId: string, input: string, approvedDigest?: string) {
  const current = savingsPeriod()
  const rows = parseCorrections(input, current)
  const periods = Array.from(new Set(rows.map(r => r.period))).sort()
  const ids = Array.from(new Set(rows.map(r => r.staffId)))
  return prisma.$transaction(async tx => {
    const actor = await tx.user.findUnique({ where: { id: actorId },
      select: { role: true, status: true, privileges: { select: { code: true } } } })
    check(actor?.status === 'ACTIVE' && (actor.role === 'ADMIN' ||
      correctionGrants.every(code => actor.privileges.some(p => p.code === code))), 'Not authorized to reconcile balances.')
    if (approvedDigest !== undefined) {
      for (const period of periods) await lockContributionPeriod(tx, period)
    }
    const sheets = await tx.memberDataMonth.findMany({
      where: { period: { lte: current } }, select: { period: true, rows: true },
    })
    const imports = indexImportedThrift(sheets)
    const users = await tx.user.findMany({
      where: { staffId: { in: ids }, status: 'ACTIVE', role: 'MEMBER', voucherEnabled: true },
      orderBy: { staffId: 'asc' },
      select: {
        id: true, name: true, staffId: true, balance: true, updatedAt: true, createdAt: true,
        monthlyContribution: true, specialContribution: true, vouchers: firstDeductionVoucherSelection,
        transactions: standaloneSavings,
        payments: { where: { type: { in: ['SAVINGS', 'CONTRIBUTION'] }, status: { in: ['PENDING', 'APPROVED'] } },
          select: { status: true, date: true, amount: true } },
        payrollLines: { where: { lineType: 'SAVINGS', status: { in: ['PENDING', 'POSTED'] } },
          select: { status: true, cycle: { select: { period: true } }, actualAmount: true } },
      },
    }).then(moneyView)
    check(users.length === ids.length, 'A member is unavailable, inactive or excluded from payroll.')
    const plans = new Map<string, number>()
    for (const period of periods) {
      const effective = await resolveContributionPlans(users, period, tx)
      for (const u of effective) {
        if (!u.specialContribution) plans.set(u.id + ':' + period, u.monthlyContribution || 0)
      }
    }
    const changes = users.map(u => {
      const staffId = u.staffId!
      const entries = rows.filter(r => r.staffId === staffId)
      const error = staffId + ': '
      check(u.id !== actorId, error + 'another administrator must review your account.')
      const audit = reconcileThrift({ ...u,
        payments: u.payments.filter(p => p.status === 'APPROVED'),
        payrollLines: u.payrollLines.filter(l => l.status === 'POSTED'),
      }, imports.get(staffId) || [], shiftSavingsPeriod(current, -1))
      check(audit.difference === 0, error + 'unexplained balance difference or overlapping entries.')
      const first = scheduledFirstDeductionPeriod(u) || savingsPeriod(u.createdAt)
      for (const r of entries) {
        check(r.name === normalizeName(u.name || '') && r.balance === u.balance, error + 'name or opening balance changed.')
        check(r.period >= first && r.amount === plans.get(u.id + ':' + r.period), error + 'check the effective savings plan for ' + r.period)
        check(!audit.byMonth.has(r.period) && !u.payments.some(p => savingsPeriod(p.date) === r.period) &&
          !u.payrollLines.some(l => l.cycle.period === r.period), error + 'existing or pending credit for ' + r.period)
      }
      const increase = entries.reduce((total, r) => total + r.amount, 0)
      return { id: u.id, updatedAt: u.updatedAt, staffId, name: u.name, before: u.balance, increase, after: u.balance + increase, entries }
    })
    const digest = createHash('sha256').update(JSON.stringify([actorId, changes])).digest('hex')
    if (approvedDigest !== undefined) {
      check(digest === approvedDigest, 'The preview has changed. Review the batch again.')
      const postedAt = new Date().toISOString()
      await tx.transaction.createMany({ data: changes.flatMap(c => c.entries.map(r => ({
        id: 'thrift-reconciliation:' + r.period + ':' + c.id,
        reference: 'thrift-reconciliation:' + r.period + ':' + c.id,
        userId: c.id, amount: r.amount, type: 'CONTRIBUTION' as const, status: 'COMPLETED' as const,
        createdAt: new Date(r.period + '-01T00:00:00Z'),
        description: 'Confirmed thrift for ' + r.period + '. Recorded ' + postedAt + ' by ' + actorId + '. Batch ' + digest.slice(0, 12),
      }))) })
      for (const c of changes) {
        const updated = await tx.user.updateMany({
          where: { id: c.id, updatedAt: c.updatedAt, balance: c.before },
          data: { balance: { increment: c.increase }, totalContributions: { increment: c.increase } },
        })
        check(updated.count === 1, 'A balance changed. Review the batch again.')
      }
    }
    return { digest, total: changes.reduce((n, c) => n + c.increase, 0), count: rows.length,
      members: changes.map(c => ({ staffId: c.staffId, name: c.name, before: c.before, increase: c.increase,
        after: c.after, periods: c.entries.map(r => r.period).join(', ') })) }
  }, { isolationLevel: 'Serializable', timeout: 60000 })
}
