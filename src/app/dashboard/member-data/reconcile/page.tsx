import { moneyView } from '@/lib/money'
import Link from 'next/link'
import { revalidatePath } from 'next/cache'
import { Corrections, type Review } from './corrections'
import { correctionGrants, CorrectionError, runCorrections } from '@/lib/thrift-corrections'
import { getServerSession } from 'next-auth/next'
import { redirect } from 'next/navigation'
import { AdminDataTable } from '@/components/admin/admin-data-table'
import { AdminHeading, AdminStats, MemberLabel } from '@/components/admin/admin-ui'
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
  ], { isolationLevel: 'RepeatableRead' }).then(moneyView)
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
  return (
    <div className="admin-page">
      <AdminHeading title="Reconcile thrift savings"
        actions={<Link className="btn-ghost" href="/dashboard/member-data">Member data</Link>} />
      <AdminStats items={[
        { label: 'Members checked', value: String(rows.length) },
        { label: 'Members with missing months', value: String(rows.filter(r => r.gap).length) },
        { label: 'Balance differences', value: String(rows.filter(r => r.audit.difference !== 0).length) },
      ]} />
      <details className="admin-form-note">
        <summary>How to verify differences through {through}</summary>
        <p>Check missing entries against payroll receipts before correcting a balance. Credits include imported thrift,
          verified adjustments, approved contributions and posted payroll. Withdrawals can explain a difference.</p>
        {actor.role === 'ADMIN' && <Link className="admin-inline-link" href="/dashboard/month-end#verified">Review verified payroll</Link>}
      </details>
      {canCorrect && <Corrections action={review} />}
      <AdminDataTable title="Thrift reconciliation" columns={['Member', 'Monthly plan', 'Credits', 'Balance', 'Review']}
        categories={[{ value: 'difference', label: 'Balance differs' }, { value: 'missing', label: 'Missing months' }]}
        numeric={[1, 2, 3]} compact={[1, 2]}
        rows={rows.map(({ member: m, audit, reasons, gap }) => ({
          key: m.id,
          searchText: [m.staffId, m.name].join(' '),
          category: [audit.difference ? 'difference' : '', gap ? 'missing' : ''],
          cells: [
            <MemberLabel key="name" name={m.name} staffId={m.staffId} />,
            formatCurrency(m.monthlyContribution || 0), audit.recorded === null ? 'Review' : formatCurrency(audit.recorded),
            formatCurrency(m.balance), audit.difference ? 'Balance' : gap ? 'Missing' : reasons.length ? 'Details' : 'Matched',
          ],
          details: <div className="space-y-4">
            {!!reasons.length && <p>{reasons.join('; ')}</p>}
            <dl className="admin-facts">
              <div><dt>Joined</dt><dd>{savingsPeriod(m.createdAt)}</dd></div>
              <div><dt>Thrift start</dt><dd>{audit.start || 'Unknown'}</dd></div>
              {periods.map(period => {
                const entry = audit.byMonth.get(period)?.[0]
                return <div key={period}><dt>{period}</dt>
                  <dd>{audit.conflicts.includes(period) ? 'Review' : entry ? formatCurrency(entry.amount) : 'No entry'}</dd></div>
              })}
            </dl>
            <Link className="admin-inline-link" href={'/dashboard/directory/' + m.id}>Open member profile</Link>
          </div>,
        }))} />
    </div>
  )
}
