import { normalizeMemberDataStaffId } from '@/lib/current-member-data'
import type { VoucherRow } from '@/lib/vouchers'
import { kobo } from './monthly-ledger'

type Deduction = Pick<VoucherRow, 'staffId' | 'name' | 'monthlySavings' | 'loanAmount'>
type Profile = {
  id: string
  name: string | null
  staffId: string | null
  department: string | null
  payments: { amount: number }[]
  loans: {
    balance: number
    monthlyPayment: number | null
    disbursementBankName: string | null
    disbursementAccountNumber: string | null
    disbursementAccountName: string | null
  }[]
}

export function monthlyReport(rows: Deduction[], profiles: Profile[]) {
  // The ledger already accounts for direct payments and payroll cutoffs.
  // Profiles supply account details only, never a second deduction calculation.
  const accounts = new Map<string, Profile | null>()
  for (const profile of profiles) {
    const key = normalizeMemberDataStaffId(profile.staffId)
    if (key) accounts.set(key, accounts.has(key) ? null : profile)
  }

  const members = new Map<string, {
    id: string; name: string | null; staffId: string | null; profile?: Profile | null
    thrift: number; deduction: number
  }>()
  rows.forEach((row, index) => {
    const staffId = normalizeMemberDataStaffId(row.staffId)
    const id = staffId ? 'staff:' + staffId : 'row:' + index
    const entry = members.get(id) ?? {
      id, name: row.name, staffId: row.staffId, profile: accounts.get(staffId), thrift: 0, deduction: 0,
    }
    entry.thrift += kobo(row.monthlySavings)
    entry.deduction += kobo(row.loanAmount)
    members.set(id, entry)
  })
  for (const profile of profiles) {
    if (!profile.loans.length && !profile.payments.length) continue
    const key = 'staff:' + normalizeMemberDataStaffId(profile.staffId)
    if (members.get(key)?.profile === profile) continue
    const id = 'account:' + profile.id
    members.set(id, { id, profile, name: profile.name, staffId: profile.staffId, thrift: 0, deduction: 0 })
  }
  const records = Array.from(members.values()).sort((a, b) => (a.name || '').localeCompare(b.name || ''))
  return {
    monthlySavingsTotal: records.reduce((sum, entry) => sum + entry.thrift, 0) / 100,
    monthlyLoanDeductionTotal: records.reduce((sum, entry) => sum + entry.deduction, 0) / 100,
    activeSavers: records.filter(row => row.thrift !== 0).map(row => ({
      ...row, department: row.profile?.department, monthlyContribution: row.thrift / 100,
    })),
    loanReportRows: records.filter(row => row.deduction !== 0 || row.profile?.loans.length || row.profile?.payments.length)
      .map(({ id, name, staffId, profile, deduction }) => {
        const loans = profile?.loans ?? []
        return {
          id, name, staffId, loans,
          balance: loans.length ? loans.reduce((sum, loan) => sum + kobo(loan.balance), 0) / 100 : null,
          monthlyPayment: loans.length && loans.every(loan => loan.monthlyPayment !== null)
            ? loans.reduce((sum, loan) => sum + kobo(loan.monthlyPayment!), 0) / 100 : null,
          directPaid: profile ? profile.payments.reduce((sum, payment) => sum + kobo(payment.amount), 0) / 100 : null,
          deduction: deduction / 100,
        }
      }),
  }
}
