import { money, moneyView } from '@/lib/money'
import { AdminSubmit } from '@/components/admin/admin-collection'
import { AdminDataTable } from '@/components/admin/admin-data-table'
import { AdminHeading, AdminStats, MemberLabel } from '@/components/admin/admin-ui'
import { FormSelect } from '@/components/ui/smart-select'
import { getServerSession } from 'next-auth/next'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { formatCurrency, formatDateTime } from '@/lib/utils'
import { ensureCycleDraft, lineLabels, postFinanceConfirmedCycle } from '@/lib/payroll'
import { savingsPeriod } from '@/lib/savings-change-policy'
import { prepareVerifiedPayroll, ReviewError, verifiedHeader } from '@/lib/verified-payroll'

function isValidPeriod(period: string) {
  return /^20\d{2}-(0[1-9]|1[0-2])$/.test(period) && period <= savingsPeriod()
}

async function uploadVerified(formData: FormData) {
  'use server'
  const actor = (await getServerSession(authOptions))?.user
  if (actor?.role !== 'ADMIN' || !actor.id) redirect('/dashboard')
  const file = formData.get('file')
  if (!(file instanceof File) || file.size > 65536) redirect('/dashboard/month-end?error=file')
  let period: string
  try {
    period = await prepareVerifiedPayroll(actor.id, await file.text())
  } catch (error) {
    const reason = error instanceof ReviewError ? error.message : 'Verify the payroll file and try again.'
    redirect('/dashboard/month-end?error=file&reason=' + encodeURIComponent(reason))
  }
  revalidatePath('/dashboard/month-end')
  redirect('/dashboard/month-end?period=' + period)
}

async function generateCycle(formData: FormData) {
  'use server'

  const session = await getServerSession(authOptions)
  if (session?.user?.role !== 'ADMIN') redirect('/dashboard')

  const period = String(formData.get('period') || '')
  if (!isValidPeriod(period)) return

  await ensureCycleDraft(period, { historicalReview: period < savingsPeriod() })

  revalidatePath('/dashboard/month-end')
  redirect('/dashboard/month-end?period=' + period)
}

async function updateLine(formData: FormData) {
  'use server'

  const session = await getServerSession(authOptions)
  if (session?.user?.role !== 'ADMIN') redirect('/dashboard')

  const lineId = String(formData.get('lineId') || '')
  const actualAmount = Number(formData.get('actualAmount') || 0)
  const status = String(formData.get('status') || 'PENDING')
  const reason = String(formData.get('reason') || '').trim()

  if (!lineId || !/^\d{1,12}(\.\d{1,2})?$/.test(String(formData.get('actualAmount')))) return
  if (!['PENDING', 'EXCLUDED'].includes(status)) return

  const line = await prisma.payrollLine.findUnique({
    where: { id: lineId },
    include: { cycle: { select: { status: true, period: true } } },
  })
  if (!line || line.cycle.status !== 'DRAFT') return

  const nextStatus: 'PENDING' | 'EXCLUDED' = status === 'EXCLUDED' ? 'EXCLUDED' : 'PENDING'
  if (nextStatus === 'PENDING' && (actualAmount === 0 ||
      (['FORM_FEE', 'MONTHLY_FEE'].includes(line.lineType) && !line.expectedAmount.eq(actualAmount)) ||
      ((line.cycle.period < savingsPeriod() || !line.expectedAmount.eq(actualAmount)) &&
        (!reason || reason.startsWith('Historical review:'))))) {
    redirect('/dashboard/month-end?error=line&period=' + line.cycle.period)
  }

  await prisma.payrollLine.updateMany({
    where: { id: lineId, cycle: { status: 'DRAFT' } },
    data: {
      actualAmount,
      status: nextStatus,
      reason: reason || null,
    },
  })

  revalidatePath('/dashboard/month-end')
}

async function confirmFinance(formData: FormData) {
  'use server'

  const session = await getServerSession(authOptions)
  if (session?.user?.role !== 'ADMIN') redirect('/dashboard')

  const cycleId = String(formData.get('cycleId') || '')
  if (!cycleId) return

  await prisma.payrollCycle.updateMany({
    where: { id: cycleId, status: 'DRAFT', lines: { some: { status: 'PENDING' } } },
    data: {
      status: 'FINANCE_CONFIRMED',
      financeConfirmedBy: session.user.id,
      financeConfirmedAt: new Date(),
    },
  })

  revalidatePath('/dashboard/month-end')
}

async function postCycle(formData: FormData) {
  'use server'

  const session = await getServerSession(authOptions)
  if (session?.user?.role !== 'ADMIN') redirect('/dashboard')

  const cycleId = String(formData.get('cycleId') || '')
  if (!cycleId) return

  if (formData.get('action') === 'reopen') {
    await prisma.payrollCycle.updateMany({
      where: { id: cycleId, status: 'FINANCE_CONFIRMED' },
      data: { status: 'DRAFT', financeConfirmedBy: null, financeConfirmedAt: null },
    })
  } else {
    try {
      await postFinanceConfirmedCycle(cycleId, session.user.id)
    } catch {
      const cycle = await prisma.payrollCycle.findUnique({ where: { id: cycleId }, select: { period: true } })
      redirect('/dashboard/month-end?error=posting&period=' + (cycle?.period || ''))
    }
  }

  revalidatePath('/dashboard/month-end')
  revalidatePath('/dashboard', 'layout')
}

export default async function MonthEndPage({ searchParams }: { searchParams: Promise<{ period?: string; error?: string; reason?: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) redirect('/login')
  if (session.user.role !== 'ADMIN') redirect('/dashboard')

  const { period = '', error, reason } = await searchParams
  const [latestCycle, cycles] = await Promise.all([
    prisma.payrollCycle.findFirst({
      where: isValidPeriod(period) ? { period } : undefined,
      orderBy: { createdAt: 'desc' },
      include: {
        lines: {
          orderBy: [{ lineType: 'asc' }, { createdAt: 'asc' }],
          include: {
            user: { select: { name: true, staffId: true, department: true } },
          },
        },
      },
    }).then(moneyView),
    prisma.payrollCycle.findMany({
      orderBy: { period: 'desc' },
      select: { id: true, period: true },
    }).then(moneyView),
  ])

  const pendingLines = latestCycle?.lines.filter((l) => l.status === 'PENDING') || []
  const posted = latestCycle?.status === 'POSTED'
  const included = posted ? latestCycle.lines.filter(line => line.status === 'POSTED') : pendingLines
  const total = (lines: typeof included) => lines.reduce((sum, l) => sum.plus(l.actualAmount ?? l.expectedAmount), money(0)).toNumber()

  return (
    <div className="admin-page">
      <AdminHeading title="Month end" actions={cycles.length > 0 && (
        <form className="flex flex-wrap items-center gap-2" key={latestCycle?.period}>
          <FormSelect name="period" className="w-40" aria-label="Payroll month" defaultValue={latestCycle?.period}>
            {cycles.map(cycle => (
              <option key={cycle.id} value={cycle.period}>
                {new Date(cycle.period + '-01T00:00:00Z').toLocaleDateString('en-NG', {
                  month: 'short', year: 'numeric', timeZone: 'UTC',
                })}
              </option>
            ))}
          </FormSelect>
          <button type="submit" className="btn-ghost">Open payroll</button>
        </form>
      )} />

      {error && <p role="alert" className="card p-4">{error === 'file' ? reason || 'Choose a file up to 64 KB.' : error === 'line'
        ? 'Not saved. Enter a positive deduction, keep fees at their scheduled amount and give a payroll reference for historical or adjusted amounts.'
        : 'Nothing was posted. Review the outstanding balances and any payments since the draft. Return to draft to correct or exclude a line.'}</p>}
      <details className="admin-form-note" open={!latestCycle}>
        <summary>Create a payroll draft</summary>
        <p>Earlier months start with every deduction excluded. Include only verified amounts.</p>
        <form action={generateCycle} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div>
            <label className="mb-1 block text-sm font-medium text-foreground">Period</label>
            <input
              aria-label="Period"
              type="month"
              name="period"
              max={savingsPeriod()}
              required
              className="rounded-lg border border-border px-3 py-2 text-sm outline-none focus:border-primary-500"
            />
          </div>
          <AdminSubmit pendingLabel="Processing..."
            className="btn-ghost"
          >
            Create draft
          </AdminSubmit>
        </form>
      </details>
      <details id="verified" className="card p-5">
        <summary className="cursor-pointer font-semibold">Review a missing month with mixed deductions</summary>
        <p className="my-3">Use one closed month per tab-separated file, including months older than three months. Only use verified payroll. Enter 0 for unused deductions. The gross must equal the breakdown. This creates a draft, not a credit.</p>
        <a className="admin-inline-link" download="verified-payroll.tsv" href={'data:text/tab-separated-values;charset=utf-8,' + encodeURIComponent(verifiedHeader + '\n')}>Download blank template</a>
        <form action={uploadVerified} className="mt-4 flex flex-wrap items-center gap-3">
          <input aria-label="Verified payroll file" name="file" type="file" accept=".tsv" required />
          <AdminSubmit className="btn-ghost" pendingLabel="Checking...">Prepare review draft</AdminSubmit>
        </form>
      </details>

      {latestCycle ? (
        <>
          <AdminStats
            items={[
              { label: 'Status', value: latestCycle.status === 'FINANCE_CONFIRMED' ? 'Finance confirmed' : posted ? 'Posted' : 'Draft' },
              { label: posted ? 'Posted lines' : 'Included lines', value: String(included.length) },
              { label: posted ? 'Posted total' : 'Draft total', value: formatCurrency(total(included)) },
            ]}
          />

          <details className="admin-form-note"><summary>Deduction totals by type</summary>
          <dl className="admin-facts mt-3">
            {Object.entries(lineLabels).map(([key, label]) => (
              <div key={key}><dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="text-lg font-semibold">{formatCurrency(total(included.filter(l => l.lineType === key)))}</dd>
              </div>
            ))}
          </dl></details>
          {latestCycle.status === 'DRAFT' && latestCycle.period < savingsPeriod() && (
            <p className="card p-4">Historical review. Only include verified deductions. Enter the payroll reference as the reason and check the totals before confirming.</p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {latestCycle.status === 'DRAFT' && pendingLines.length > 0 && (
              <form action={confirmFinance}>
                <input type="hidden" name="cycleId" value={latestCycle.id} />
                <AdminSubmit pendingLabel="Processing..."
                  className="btn-primary"
                >
                  Confirm salary paid and transfer received
                </AdminSubmit>
              </form>
            )}
            {latestCycle.status === 'FINANCE_CONFIRMED' && (
              <form action={postCycle}>
                <input type="hidden" name="cycleId" value={latestCycle.id} />
                <AdminSubmit pendingLabel="Processing..."
                  className="btn-primary"
                >
                  Post deductions
                </AdminSubmit>
                <button className="btn-ghost ml-2" type="submit" name="action" value="reopen">Return to draft</button>
              </form>
            )}
            {latestCycle.status === 'POSTED' && (
              <span className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">
                Posted at {latestCycle.postedAt ? formatDateTime(latestCycle.postedAt) : '-'}
              </span>
            )}
          </div>

          {!latestCycle.lines.length ? <p className="admin-empty">No deductions in this payroll.</p> :
            <AdminDataTable title="Payroll deductions" columns={['Member', 'Deduction', 'Status', 'Expected', 'Actual']}
              numeric={[3, 4]} compact={[1, 2, 3]}
              rows={latestCycle.lines.map(line => ({
                key: line.id,
                searchText: [line.user?.name, line.user?.staffId, lineLabels[line.lineType], line.status].join(' '),
                cells: [
                  <span key="member">
                    <MemberLabel name={line.user?.name} staffId={line.user?.staffId} />
                    <span className="admin-narrow">{lineLabels[line.lineType]}</span>
                    {line.status === 'EXCLUDED' && <span className="admin-narrow ledger-warning">Excluded</span>}
                  </span>,
                  lineLabels[line.lineType],
                  line.status === 'PENDING' ? 'Included' : line.status === 'EXCLUDED' ? 'Excluded' : 'Posted',
                  formatCurrency(line.expectedAmount),
                  formatCurrency(line.actualAmount ?? line.expectedAmount),
                ],
                details: <>
                  <p>{line.user?.department}</p>
                  <p>Expected: {formatCurrency(line.expectedAmount)}</p>
                  <form action={updateLine} className="admin-edit-line">
                    <input type="hidden" name="lineId" value={line.id} />
                      <div>
                        <label className="text-xs text-muted-foreground">Actual</label>
                        <input
                          aria-label="Actual Amount"
                          name="actualAmount"
                          type="number"
                          min={0}
                          step="0.01"
                          defaultValue={line.actualAmount ?? line.expectedAmount}
                          disabled={latestCycle.status !== 'DRAFT'}
                          className="mt-1 w-full rounded-lg border border-border px-2 py-1 text-sm outline-none focus:border-primary-500 disabled:bg-surface-2"
                        />
                      </div>
                      <div>
                        <label className="text-xs text-muted-foreground">Status</label>
                        <FormSelect
                          aria-label="Status"
                          name="status"
                          defaultValue={line.status}
                          disabled={latestCycle.status !== 'DRAFT' || line.status === 'POSTED'}
                          className="w-full"
                        >
                          <option value="PENDING">Pending</option>
                          <option value="EXCLUDED">Excluded</option>
                          {line.status === 'POSTED' && <option value="POSTED">Posted</option>}
                        </FormSelect>
                      </div>
                      <div>
                        <label className="text-xs text-muted-foreground">Reason</label>
                        <input
                          aria-label="Reason"
                          name="reason"
                          type="text"
                          defaultValue={line.reason || ''}
                          disabled={latestCycle.status !== 'DRAFT'}
                          className="mt-1 w-full rounded-lg border border-border px-2 py-1 text-sm outline-none focus:border-primary-500 disabled:bg-surface-2"
                        />
                      </div>
                      {latestCycle.status === 'DRAFT' && (
                        <div>
                          <AdminSubmit pendingLabel="Processing..."
                            className="btn-ghost"
                          >
                            Save deduction
                          </AdminSubmit>
                        </div>
                      )}

                  </form>
                </>,
              }))} />}
        </>
      ) : (
        <div className="rounded-xl border border-border bg-surface p-8 text-center text-muted-foreground">
          No cycle yet. Generate a month-end draft.
        </div>
      )}
    </div>
  )
}
