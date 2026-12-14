import Link from 'next/link'
import { revalidatePath } from 'next/cache'
import { Corrections, type Review } from './corrections'
import { correctionGrants, CorrectionError, runCorrections } from '@/lib/thrift-corrections'
import { getServerSession } from 'next-auth/next'
import { redirect } from 'next/navigation'
import { AdminHeading, AdminStats } from '@/components/admin/admin-ui'
import { authOptions } from '@/lib/auth'
import { getUserPrivilegeCodes, PRIVILEGE_CODES } from '@/lib/access'
import { firstDeductionVoucherSelection } from '@/lib/member-deduction-schedule'
import { prisma } from '@/lib/prisma'
import { savingsPeriod, shiftSavingsPeriod } from '@/lib/savings-change-policy'
import { indexImportedThrift, reconcileThrift, standaloneSavings } from '@/lib/savings-reconciliation'
import { formatCurrency } from '@/lib/utils'

async function review(state: Review, form: FormData): Promise<Review> {
  'use server'
  if (form.has('cancel')) return {}
  const actor = (await getServerSession(authOptions))?.user
  if (!actor?.id) redirect('/login')
  try {
    const file = form.get('file')
    if (file instanceof File && file.size > 0 && file.size <= 65536) {
      const input = await file.text()
      return { input, batch: await runCorrections(actor.id, input) }
    }
    if (!state.posted && state.input && state.input.length <= 65536 && state.batch?.digest && form.has('confirmed')) {
      const batch = await runCorrections(actor.id, state.input, state.batch.digest)
      revalidatePath('/dashboard', 'layout')
      return { batch, posted: true }
    }
    return { error: 'Choose a valid file up to 64 KB and preview it first.' }
  } catch (error) {
    return { error: error instanceof CorrectionError ? error.message : 'Could not verify the batch. Refresh and check the ledger before retrying.' }
  }
}

export default async function ReconciliationPage() {
  const actor = (await getServerSession(authOptions))?.user
  if (!actor?.id) redirect('/login')
  let canCorrect = actor.role === 'ADMIN'
  if (!canCorrect) {
    const grants = await getUserPrivilegeCodes(actor.id)
    canCorrect = correctionGrants.every(code => grants.some(g => g === code))
    if (!grants.includes(PRIVILEGE_CODES.EDIT_MEMBERS) || !grants.includes(PRIVILEGE_CODES.VIEW_FINANCE)) {
      redirect('/dashboard')
    }
  }
  const current = savingsPeriod()
  const through = shiftSavingsPeriod(current, -1)
  const periods = [-3, -2, -1].map(n => shiftSavingsPeriod(current, n))
  const [sheets, members] = await prisma.$transaction([
    prisma.memberDataMonth.findMany({
      where: { period: { lte: current } }, orderBy: { period: 'asc' }, select: { period: true, rows: true },
    }),
    prisma.user.findMany({
      where: { role: 'MEMBER', status: { in: ['ACTIVE', 'SUSPENDED'] } },
      orderBy: { staffId: 'asc' },
      select: {
        id: true, staffId: true, name: true, createdAt: true, balance: true, status: true,
        monthlyContribution: true, voucherEnabled: true, vouchers: firstDeductionVoucherSelection,
        transactions: standaloneSavings,
        payments: {
          where: { status: 'APPROVED', type: { in: ['CONTRIBUTION', 'SAVINGS'] } },
          select: { amount: true, date: true },
        },
        payrollLines: {
          where: { lineType: 'SAVINGS', status: 'POSTED', cycle: { status: 'POSTED' } },
          select: { actualAmount: true, cycle: { select: { period: true } } },
        },
      },
    }),
  ], { isolationLevel: 'RepeatableRead' })
  const imports = indexImportedThrift(sheets)
  const rows = members.map(member => {
    const key = member.staffId?.replace(/\s/g, '').toUpperCase() || ''
    const audit = reconcileThrift(member, imports.get(key) || [], through)
    const inactive = member.status !== 'ACTIVE' || !member.voucherEnabled || !member.monthlyContribution
    const reasons = []
    if (audit.conflicts.length) reasons.push('Overlapping or invalid entries: ' + audit.conflicts.join(', '))
    if (audit.difference) reasons.push('Balance differs from recorded credits')
    if (inactive) reasons.push('No current thrift plan or excluded')
    else if (!audit.start) reasons.push('No start recorded')
    else if (audit.start > through) reasons.push('Starts ' + audit.start)
    else if (audit.gaps.length) reasons.push('No entry: ' + audit.gaps.join(', '))
    return { member, audit, reasons, gap: !inactive && audit.gaps.length > 0 }
  })
  const headings = ['Staff ID', 'Member', 'Joined', 'Thrift start', 'Monthly plan now', 'Recorded credits',
    'Balance now', ...periods, 'Review']
  return (
    <div className="admin-page">
      <AdminHeading section="Member data" title="Reconcile thrift savings"
        description="Compare member balances and thrift records. Missing entries are not proof of payment."
        actions={<Link className="btn-ghost" href="/dashboard/member-data">Back to member data</Link>} />
      <AdminStats items={[
        { label: 'Members reviewed', value: String(rows.length) },
        { label: 'Missing monthly records', value: String(rows.filter(r => r.gap).length), note: 'Members with a current thrift plan' },
        { label: 'Balance or source review', value: String(rows.filter(r => r.audit.difference !== 0).length) },
      ]} />
      {canCorrect && <Corrections action={review} />}
      <p className="text-sm leading-6">
        Credits include imported thrift, verified adjustments, approved contributions and posted payroll, not projections or fees.
        Withdrawals and manual adjustments can explain differences. Check missing months through {through}
        {' '}against payroll receipts. A dash means no entry. Overlaps require review.
      </p>
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead><tr>{headings.map(h => <th key={h} className="whitespace-nowrap p-3">{h}</th>)}</tr></thead>
          <tbody>{rows.map(({ member: m, audit, reasons }) => (
            <tr key={m.id} className="border-t align-top">
              <td className="p-3"><Link className="admin-inline-link" href={'/dashboard/directory/' + m.id}>{m.staffId || 'Profile'}</Link></td>
              <td className="p-3 whitespace-nowrap">{m.name}</td>
              <td className="p-3">{savingsPeriod(m.createdAt)}</td>
              <td className="p-3">{audit.start || 'Unknown'}</td>
              <td className="p-3">{formatCurrency(m.monthlyContribution || 0)}</td>
              <td className="p-3">{audit.recorded === null ? 'Review' : formatCurrency(audit.recorded)}</td>
              <td className="p-3 font-semibold">{formatCurrency(m.balance)}</td>
              {periods.map(p => {
                const entry = audit.byMonth.get(p)?.[0]
                return <td className="p-3" key={p}>{audit.conflicts.includes(p) ? 'Review' : entry ? formatCurrency(entry.amount) : '—'}</td>
              })}
              <td className="min-w-64 p-3">{reasons.join('; ') || 'No gap found'}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  )
}
