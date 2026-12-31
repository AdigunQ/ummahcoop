import { savingsPeriod } from './savings-change-policy'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import {
  firstDeductionVoucherSelection,
  scheduledFirstDeductionPeriod,
} from '@/lib/member-deduction-schedule'

export async function importedMemberRows(staffId: string, db: Prisma.TransactionClient = prisma) {
  return db.$queryRaw<Array<{ period: string; row: Record<string, unknown> }>>`
      SELECT m.period, entry.row
      FROM member_data_months m
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(m.rows) = 'array' THEN m.rows ELSE '[]'::jsonb END
      ) AS entry(row)
      WHERE upper(regexp_replace(coalesce(entry.row->>'Staff ID', entry.row->>'Employee No.', ''), '[[:space:]]', '', 'g'))
        = ${staffId.replace(/\s+/g, '').toUpperCase()}
      ORDER BY m.period ASC
    `
}

export async function getMemberFirstDeduction(userId: string, staffId: string | null) {
  const schedule = await prisma.user.findUnique({
    where: { id: userId },
    select: { vouchers: firstDeductionVoucherSelection },
  })
  const confirmedPeriod = schedule && scheduledFirstDeductionPeriod(schedule)
  if (confirmedPeriod) return { period: confirmedPeriod, confirmedStart: true }

  const payment = await prisma.payment.findFirst({
    where: { userId, type: { in: ['CONTRIBUTION', 'SAVINGS'] }, status: 'APPROVED', amount: { gt: 0 } },
    orderBy: { date: 'asc' },
    select: { date: true },
  })
  const posted = await prisma.payrollLine.findFirst({
    where: { userId, status: 'POSTED', actualAmount: { gt: 0 }, cycle: { status: 'POSTED' },
      lineType: { in: ['SAVINGS', 'SPECIAL_SAVINGS'] } },
    orderBy: { cycle: { period: 'asc' } }, select: { cycle: { select: { period: true } } },
  })
  let period = [payment && savingsPeriod(payment.date), posted?.cycle.period].filter(Boolean).sort()[0] ?? null

  if (staffId) {
    // Return only this member's rows, rather than loading everyone's ledger.
    const history = await importedMemberRows(staffId)
    const first = history.find(({ row }) =>
      ['Monthly Saving', 'Thrift Savings', 'Special Saving', 'Special Savings', 'Loan', 'Commodity', 'Amount', 'Total']
        .some((key) => {
          const amount = Number(String(row[key] ?? '').replace(/[₦,\s]/g, ''))
          return Number.isFinite(amount) && amount > 0
        })
    )
    if (first && (!period || first.period < period)) period = first.period
  }
  return { period, confirmedStart: false }
}

export function formatMembershipMonth(period: string | null): string {
  if (!period || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return 'Not recorded'
  return new Intl.DateTimeFormat('en-NG', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(`${period}-01T00:00:00Z`))
}
