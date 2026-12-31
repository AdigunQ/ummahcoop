import { money } from './money'
import { getMemberRecords } from './member-statement'

export type MemberFinanceSummary = {
  loanCount: number
  loanPrincipal: number
  loanCollected: number
  loanCharges: number
  loanPaid: number
  loanOutstanding: number
  loanRepaymentStartPeriod: string | null
  commodityCount: number
  commodityPrincipal: number
  commodityCollected: number
  commodityPaid: number
  commodityOutstanding: number
  commodityRepaymentStartPeriod: string | null
  ledgerPeriod: string | null
}

export async function getMemberStatement(userId: string, staffId: string | null | undefined) {
  const { deductions, member } = await getMemberRecords(userId, staffId ?? null)
  const sum = (values: number[]) => values.reduce((n, value) => n.plus(value), money(0))
  const loanPaid = sum(deductions.map(row => row.loan))
  const commodityPaid = sum(deductions.map(row => row.commodity))
  // Imported principal can be mirrored in legacy loan records. V2 transfers
  // have an explicit funding timestamp and are separate, subsequent facilities.
  const legacy = member.loans.filter(l => !l.disbursedAt)
  const funded = member.loans.filter(l => l.disbursedAt)
  const legacyPrincipal = Math.max(member.loanPrincipal, sum(legacy.map(l => l.amount)).toNumber())
  const loanPrincipal = sum(funded.map(l => l.amount)).plus(legacyPrincipal)
  const charges = sum(member.loans.map(l => money(l.totalRepayable ?? l.amount).minus(l.amount).toNumber()))
  const bookedDebt = sum(member.loans.map(l => l.balance))
  const commodityPrincipal = Math.max(member.commodityPrincipal,
    sum(member.commodityRequests.map(c => c.adminQuotedPrice ?? c.preferredBudget)).toNumber())
  const summary: MemberFinanceSummary = {
    loanCount: Math.max(member.loans.length, legacyPrincipal > 0 || loanPaid.gt(0) ? 1 : 0),
    loanPrincipal: loanPrincipal.toNumber(),
    loanCollected: loanPrincipal.toNumber(),
    loanPaid: loanPaid.toNumber(),
    loanCharges: charges.toNumber(),
    loanOutstanding: funded.length || (legacy.length && member.loanPrincipal === 0 && bookedDebt.isZero())
      ? bookedDebt.toNumber()
      : loanPrincipal.gt(0) ? Math.max(0, loanPrincipal.plus(charges).minus(loanPaid).toNumber())
        : Math.max(bookedDebt.toNumber(), member.loanBalance),
    loanRepaymentStartPeriod: deductions.find(row => row.loan > 0)?.period ?? null,
    commodityCount: Math.max(member.commodityRequests.length, commodityPrincipal > 0 || commodityPaid.gt(0) ? 1 : 0),
    commodityPrincipal,
    commodityCollected: commodityPrincipal,
    commodityPaid: commodityPaid.toNumber(),
    commodityOutstanding: Math.max(0, money(commodityPrincipal).minus(commodityPaid).toNumber()),
    commodityRepaymentStartPeriod: deductions.find(row => row.commodity > 0)?.period ?? null,
    ledgerPeriod: deductions.at(-1)?.period ?? null,
  }
  return { summary, deductions }
}

export async function getMemberFinanceSummary(
  userId: string,
  staffId: string | null | undefined
): Promise<MemberFinanceSummary> {
  try {
    return (await getMemberStatement(userId, staffId)).summary
  } catch (error) {
    console.error('[member-finance] summary unavailable', error)
    throw new Error('Member financial records are temporarily unavailable.')
  }
}
