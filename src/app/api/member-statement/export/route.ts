import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth/next'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { LOAN_REQUEST_POLICY } from '@/lib/loan-request'
import { money } from '@/lib/money'
import { getMemberStatement } from '@/lib/member-finance'

// Statements depend on the signed-in member and must never be prerendered.
export const dynamic = 'force-dynamic'

function normalizeStaffId(value: unknown): string {
  return String(value || '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/[^a-zA-Z0-9-]/g, '')
    .toUpperCase()
}

function escapeCsv(value: unknown): string {
  const raw = String(value ?? '')
  const escapedForSpreadsheet = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw
  if (/["\n,]/.test(escapedForSpreadsheet)) {
    return `"${escapedForSpreadsheet.replace(/"/g, '""')}"`
  }
  return escapedForSpreadsheet
}

function safeNumber(value: unknown): number {
  const number = typeof value === 'number' ? value : Number(value ?? 0)
  return Number.isFinite(number) ? number : 0
}

function buildSavingsHeader(): string[] {
  return [
    'Section',
    'Employee No.',
    'Employee Name',
    'Amount',
    'Month',
    'Monthly Saving',
    'Special Saving',
    'Loan',
    'Management Fee',
    'Commodity',
    'Monthly Fee',
    'Form Fee',
    'Total',
    'Member Type',
  ]
}

function buildLoanHeader(): string[] {
  return [
    'Section',
    'Date',
    'Employee No.',
    'Employee Name',
    'Loan Amount',
    'Purpose',
    'Duration Months',
    'Interest Rate (%)',
    'Admin Charge',
    'Status',
    'Paid So Far',
    'Balance',
  ]
}

function buildCommodityHeader(): string[] {
  return [
    'Section',
    'Date',
    'Employee No.',
    'Employee Name',
    'Item',
    'Preferred Budget',
    'Status',
    'Admin Quote',
    'Repayment Plan (months)',
    'Paid So Far',
    'Outstanding',
    'Notes',
  ]
}

async function buildStatementResponse() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email || !session.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  if (session.user.role !== 'MEMBER') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      name: true,
      staffId: true,
    },
  })

  if (!user?.staffId) {
    return NextResponse.json({ error: 'Staff ID missing' }, { status: 400 })
  }

  const staffId = user.staffId
  const normalizedStaffId = normalizeStaffId(staffId)
  const targetName = user.name || staffId
  const { summary: financeSummary, deductions: savingsRows } = await getMemberStatement(session.user.id, staffId)
  const loans = await prisma.loan.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: 'asc' },
    select: {
      createdAt: true,
      amount: true,
      purpose: true,
      duration: true,
      interestRate: true,
      status: true,
      balance: true,
      repayments: { select: { amount: true } },
    },
  })

  const commodities = await prisma.commodityRequest.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: 'asc' },
    select: {
      createdAt: true,
      itemCategory: true,
      itemModel: true,
      preferredBudget: true,
      status: true,
      adminQuotedPrice: true,
      adminApprovedMonths: true,
      adminFeedback: true,
      repayments: { select: { amount: true } },
    },
  })

  const lines: Array<(string | number)[]> = []
  lines.push(buildSavingsHeader())

  for (const row of savingsRows) {
    lines.push([
      'Savings', staffId, targetName, row.savings, row.period, row.thriftSavings, row.specialSavings,
      row.loan, row.managementFee, row.commodity, row.charges, row.newMemberFee, row.total, row.memberType,
    ])
  }

  lines.push([])
  lines.push(buildLoanHeader())

  if (loans.length === 0 && financeSummary.loanCount === 0) {
    lines.push([
      'Loan',
      '-',
      staffId,
      targetName,
      0,
      'No loan records',
      0,
      LOAN_REQUEST_POLICY.adminChargePercent,
      0,
      '-',
      0,
      0,
    ])
  } else if (loans.length === 0) {
    lines.push([
      'Loan',
      financeSummary.ledgerPeriod || '-',
      staffId,
      targetName,
      financeSummary.loanCollected,
      'Imported member ledger',
      0,
      0,
      0,
      'APPROVED',
      financeSummary.loanPaid,
      financeSummary.loanOutstanding,
    ])
  } else {
    for (const loan of loans) {
      const adminChargeRate = loan.interestRate ?? LOAN_REQUEST_POLICY.adminChargePercent
      const adminCharge = money(loan.amount).mul(adminChargeRate).div(100).toDecimalPlaces(2).toNumber()
      const paid = loan.repayments.reduce((sum, repayment) => sum.plus(repayment.amount), money(0)).toNumber()
      lines.push([
        'Loan',
        new Date(loan.createdAt).toISOString(),
        staffId,
        targetName,
        safeNumber(loan.amount),
        loan.purpose || 'N/A',
        safeNumber(loan.duration),
        safeNumber(adminChargeRate),
        safeNumber(adminCharge),
        loan.status || 'PENDING',
        paid,
        safeNumber(loan.balance),
      ])
    }
  }

  lines.push([])
  lines.push(buildCommodityHeader())

  if (commodities.length === 0 && financeSummary.commodityCount === 0) {
    lines.push([
      'Commodity',
      '-',
      staffId,
      targetName,
      '-',
      0,
      'No Request',
      '-',
      '-',
      0,
      0,
      'No commodity requests yet.',
    ])
  } else if (commodities.length === 0) {
    lines.push([
      'Commodity',
      financeSummary.ledgerPeriod || '-',
      staffId,
      targetName,
      'Imported member ledger',
      financeSummary.commodityCollected,
      'APPROVED',
      financeSummary.commodityCollected,
      '',
      financeSummary.commodityPaid,
      financeSummary.commodityOutstanding,
      '',
    ])
  } else {
    for (const commodity of commodities) {
      const paid = commodity.repayments.reduce(
        (sum, repayment) => sum.plus(repayment.amount), money(0)).toNumber()
      const collected = safeNumber(commodity.adminQuotedPrice || commodity.preferredBudget)
      lines.push([
        'Commodity',
        new Date(commodity.createdAt).toISOString(),
        staffId,
        targetName,
        `${commodity.itemCategory}${commodity.itemModel ? ` (${commodity.itemModel})` : ''}`.trim(),
        safeNumber(commodity.preferredBudget),
        commodity.status || 'PENDING',
        commodity.adminQuotedPrice?.toNumber() ?? '',
        commodity.adminApprovedMonths || '',
        paid,
        commodity.status === 'APPROVED' ? Math.max(0, money(collected).minus(paid).toNumber()) : 0,
        commodity.adminFeedback || '',
      ])
    }
  }

  const csv = lines.map((row) => row.map((cell) => escapeCsv(cell)).join(',')).join('\n')
  const filename = `statement-${normalizedStaffId}.csv`

  return new NextResponse(`\uFEFF${csv}`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  })
}

export async function GET() {
  try {
    return await buildStatementResponse()
  } catch (error) {
    console.error('[member-statement] export unavailable', error)
    return NextResponse.json(
      { error: 'Your statement is temporarily unavailable. Please try again.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    )
  }
}
