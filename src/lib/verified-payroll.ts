import type { PayrollLineType } from '@prisma/client'
import { lockContributionPeriod } from './contribution-period-lock'
import { money } from './money'
import { buildDraftLines, lineLabels } from './payroll'
import { prisma } from './prisma'
import { savingsPeriod } from './savings-change-policy'

const columns: PayrollLineType[] = ['SAVINGS', 'SPECIAL_SAVINGS', 'MONTHLY_FEE', 'FORM_FEE', 'LOAN_REPAYMENT', 'COMMODITY_REPAYMENT']
export const verifiedHeader = ['Staff ID', 'Name', 'Month', 'Reference', ...columns.map(key => lineLabels[key]), 'Gross'].join('\t')
export class ReviewError extends Error {}
const normalize = (s: string) => s.trim().toLowerCase().replace(/[,\s]+/g, ' ')

export function parseVerifiedPayroll(input: string, current = savingsPeriod()) {
  const [header, ...lines] = input.trim().split(/\r?\n/)
  if (header !== verifiedHeader || !lines.length || lines.length > 300) {
    throw new ReviewError('Use the template with 1 to 300 members in one closed month.')
  }
  const seen = new Set<string>()
  const rows = lines.map((line, i) => {
    const [staffId, name, period, reference, ...values] = line.split('\t')
    const error = 'Row ' + (i + 2) + ': '
    if (!/^\d{6}$/.test(staffId) || !name?.trim() || seen.has(staffId) || !reference?.trim() || reference.length > 120) {
      throw new ReviewError(error + 'check the unique six-digit Staff ID, name and payroll reference.')
    }
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(period) || period >= current) {
      throw new ReviewError(error + 'use a closed month in YYYY-MM format.')
    }
    if (values.length !== columns.length + 1 || !values.every(v => /^\d{1,12}(\.\d{1,2})?$/.test(v))) {
      throw new ReviewError(error + 'enter each amount without commas. Use 0 for unused columns.')
    }
    const gross = money(values.pop()!)
    if (gross.lte(0) || !values.reduce((sum, v) => sum.plus(v), money(0)).eq(gross)) {
      throw new ReviewError(error + 'the breakdown does not equal the gross deduction.')
    }
    seen.add(staffId)
    return { staffId, name, period, reference, parts: columns.map((key, j) => ({ key, amount: money(values[j]) })) }
  })
  if (rows.some(row => row.period !== rows[0].period)) throw new ReviewError('Use a separate file for each month.')
  return rows
}

// Confirmed history still follows the normal month-end review and posting workflow.
// A file must never reopen a posted month or overwrite a draft in progress.
export async function prepareVerifiedPayroll(actorId: string, input: string) {
  const rows = parseVerifiedPayroll(input)
  const { period } = rows[0]
  return prisma.$transaction(async tx => {
    const admin = await tx.user.findFirst({ where: { id: actorId, role: 'ADMIN', status: 'ACTIVE' }, select: { id: true } })
    if (!admin) throw new ReviewError('Admin review required.')
    await lockContributionPeriod(tx, period)
    if (await tx.payrollCycle.findUnique({ where: { period } })) throw new ReviewError('This month already has a payroll cycle. Review that cycle instead.')
    const members = await tx.user.findMany({ where: { staffId: { in: rows.map(r => r.staffId) } },
      select: { id: true, staffId: true, name: true, loans: { where: { status: 'APPROVED' }, select: { id: true, balance: true } },
        commodityRequests: { where: { status: 'APPROVED' }, select: { id: true, adminQuotedPrice: true, repayments: { select: { amount: true } } } } } })
    const cycle = await tx.payrollCycle.create({ data: { period, status: 'DRAFT' } })
    const schedule = await buildDraftLines(cycle.id, period, tx)
    const lines = []
    for (const row of rows) {
      const member = members.find(m => m.staffId === row.staffId)
      if (!member?.name || normalize(member.name) !== normalize(row.name)) throw new ReviewError(row.staffId + ': verify the member name and Staff ID.')
      for (const { key, amount } of row.parts) {
        if (amount.isZero()) continue
        const candidates = schedule.filter(l => l.userId === member.id && l.lineType === key)
        if (candidates.length !== 1) throw new ReviewError(row.staffId + ': ' + lineLabels[key] + ' is already recorded, not scheduled or ambiguous.')
        const line = candidates[0]
        const loan = member.loans.find(l => l.id === line.loanId)
        const item = member.commodityRequests.find(c => c.id === line.commodityRequestId)
        const unpaid = item?.adminQuotedPrice && item.repayments.reduce((n, p) => n.minus(p.amount), item.adminQuotedPrice)
        if ((key === 'MONTHLY_FEE' || key === 'FORM_FEE') && !amount.eq(line.expectedAmount) ||
            (loan && amount.gt(loan.balance)) || (unpaid && amount.gt(unpaid))) {
          throw new ReviewError(row.staffId + ': verify ' + lineLabels[key] + ' against the scheduled fee or outstanding amount.')
        }
        lines.push({ ...line, actualAmount: amount, reason: 'Verified payroll: ' + row.reference.trim() })
      }
    }
    await tx.payrollLine.createMany({ data: lines })
    return period
  }, { timeout: 30000 })
}
