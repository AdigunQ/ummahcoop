import Link from 'next/link'
import { ArrowUpRight, ChevronRight } from 'lucide-react'
import { moneyView } from '@/lib/money'
import { getCurrentMemberLiveDataset, getCurrentMemberReportDataset } from '@/lib/current-member-data'
import { prisma } from '@/lib/prisma'
import { formatCurrency } from '@/lib/utils'
import { resolveVoucherPeriod } from '@/lib/vouchers'
import { ledgerStatus } from '@/components/admin/monthly-ledger'
import { canOpenAdminRoute } from '@/components/admin/overview-access'
import { getReviewCounts } from './review-counts'
import { reviewLinks } from './workspace-links'
import { PayrollChart, type MonthPoint } from './payroll-chart'

type TrendRow = MonthPoint & { registrations: number }

function toPeriod(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function formatPeriodLabel(period: string): string {
  const match = period.trim().match(/^(20\d{2})-(0?[1-9]|1[0-2])$/)
  if (!match) return period

  const year = Number(match[1])
  const month = Number(match[2])
  if (!Number.isFinite(year) || !Number.isFinite(month)) return period

  return new Date(year, month - 1, 1).toLocaleDateString('en-NG', {
    month: 'short',
    year: 'numeric',
  })
}

function sum(values: number[]) {
  return values.reduce((acc, value) => acc + Math.round(value * 100), 0) / 100
}


async function loadTrends() {
  const { period: currentMonth, start: now } = resolveVoucherPeriod()
  const currentDatasetPromise = getCurrentMemberLiveDataset(currentMonth)
  const starts = Array.from({ length: 6 }, (_, i) => new Date(now.getFullYear(), now.getMonth() - 5 + i, 1))
  const workbooks = prisma.memberDataMonth.findMany({
    where: { period: { in: starts.map(toPeriod) } }, select: { period: true },
  })
  const trends = await Promise.all(
    starts.map(async (start): Promise<TrendRow> => {
      const end = new Date(start.getFullYear(), start.getMonth() + 1, 1)
      const period = toPeriod(start)
      const [registrations, dataset, saved] = await Promise.all([
        prisma.user.count({ where: { role: 'MEMBER', createdAt: { gte: start, lt: end } } }),
        period === currentMonth ? currentDatasetPromise : getCurrentMemberReportDataset(period),
        workbooks,
      ])
      return {
        period,
        label: formatPeriodLabel(period),
        status: ledgerStatus(period, currentMonth, !!dataset.posted, saved.some(row => row.period === period)),
        registrations,
        newMemberFeeRevenue: sum(dataset.rows.map(row => row.newMemberFee)),
        chargeRevenue: sum(dataset.rows.map(row => row.monthlyCharges)),
        savingsBasis: sum(dataset.rows.map(row => row.monthlySavings + row.specialSavings)),
        voucherTotal: dataset.totals.totalSavings,
      }
    }),
  )
  return { current: await currentDatasetPromise, trends }
}

type AdminProps = { privilegeCodes?: string[] }

function ReportLink({ privilegeCodes }: AdminProps) {
  if (!canOpenAdminRoute('/dashboard/vouchers', privilegeCodes)) return null
  return <Link href="/dashboard/vouchers" className="v-button">Generate report</Link>
}

export async function AdminAnalytics({ privilegeCodes }: AdminProps) {
  const { trends } = await loadTrends()
  const charges = sum(trends.map(row => row.chargeRevenue))
  const formFees = sum(trends.map(row => row.newMemberFeeRevenue))
  const total = sum(trends.map(row => row.voucherTotal))
  const savings = sum(trends.map(row => row.savingsBasis))
  const registrations = sum(trends.map(row => row.registrations))
  const mayViewMembers = canOpenAdminRoute('/dashboard/member-data', privilegeCodes)
  const summary = {
    period: '', label: 'Total', registrations, voucherTotal: total, savingsBasis: savings,
    chargeRevenue: charges, newMemberFeeRevenue: formFees, status: '',
  }
  return (
    <div className="v-page admin-overview">
      <header className="v-title">
        <h1>Analytics</h1>
        <ReportLink privilegeCodes={privilegeCodes} />
      </header>
      <div className="v-columns">
        <PayrollChart data={trends} analytics />
        <section className="v-panel">
          <h2>Member fees</h2>
          <strong className="v-figure">{formatCurrency(charges + formFees)}</strong>
          <dl className="v-amounts">
            <div><dt>Monthly fees</dt><dd>{formatCurrency(charges)}</dd></div>
            <div><dt>Form fees</dt><dd>{formatCurrency(formFees)}</dd></div>
          </dl>
        </section>
      </div>
      <section className="v-panel">
        <div className="v-head">
          <h2>Monthly breakdown</h2>
          {mayViewMembers && (
            <Link href="/dashboard/member-data" className="v-inline">Member data <ArrowUpRight size={17} /></Link>
          )}
        </div>
        <div className="v-activity monthly-compact">
          <div className="v-head"><span>Month</span><span>Total deductions</span></div>
          {[...trends, summary].map(row => (
            <details key={row.period || 'total'}>
              <summary>
                <span>{row.label}{row.period && <small>{row.status}</small>}</span>
                <strong>{formatCurrency(row.voucherTotal)}</strong>
                <ChevronRight size={18} aria-hidden />
              </summary>
              <dl className="v-amounts">
                <div><dt>Savings</dt><dd>{formatCurrency(row.savingsBasis)}</dd></div>
                <div><dt>Monthly fees</dt><dd>{formatCurrency(row.chargeRevenue)}</dd></div>
                <div><dt>Form fees</dt><dd>{formatCurrency(row.newMemberFeeRevenue)}</dd></div>
                <div><dt>Registrations</dt><dd>{row.registrations}</dd></div>
              </dl>
              {mayViewMembers && row.period && (
                <Link className="v-inline" href={'/dashboard/member-data?period=' + row.period}>
                  View {row.label} ledger <ArrowUpRight size={17} />
                </Link>
              )}
            </details>
          ))}
        </div>
        <div className="v-scroll monthly-wide" role="region" aria-label="Monthly breakdown" tabIndex={0}>
          <table className="v-table">
            <thead><tr>
              {['Month', 'Status', 'Registrations', 'Form fees', 'Monthly fees', 'Savings', 'Total deductions']
                .map(label => <th key={label} scope="col">{label}</th>)}
            </tr></thead>
            <tbody>
              {trends.map(row => (
                <tr key={row.period}>
                  <th scope="row">{mayViewMembers
                    ? <Link className="admin-inline-link" href={'/dashboard/member-data?period=' + row.period}>{row.label}</Link>
                    : row.label}</th>
                  <td>{row.status}</td>
                  <td>{row.registrations}</td>
                  <td>{formatCurrency(row.newMemberFeeRevenue)}</td>
                  <td>{formatCurrency(row.chargeRevenue)}</td>
                  <td>{formatCurrency(row.savingsBasis)}</td>
                  <td><b>{formatCurrency(row.voucherTotal)}</b></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr>
              <th colSpan={2} scope="row">Total</th>
              <td>{registrations}</td>
              <td>{formatCurrency(formFees)}</td><td>{formatCurrency(charges)}</td>
              <td>{formatCurrency(savings)}</td><td>{formatCurrency(total)}</td>
            </tr></tfoot>
          </table>
        </div>
      </section>
    </div>
  )
}

export async function AdminOverview({ privilegeCodes }: AdminProps) {
  const [{ current, trends }, counts, activeMembers, loans, commodities] = await Promise.all([
    loadTrends(),
    getReviewCounts(),
    prisma.user.count({ where: { role: 'MEMBER', status: 'ACTIVE' } }),
    prisma.loan.findMany({
      where: { status: 'APPROVED', balance: { gt: 0 } },
      select: { balance: true },
    }).then(moneyView),
    prisma.commodityRequest.findMany({
      where: { status: 'APPROVED' },
      select: { adminQuotedPrice: true, preferredBudget: true, repayments: { select: { amount: true } } },
    }).then(moneyView),
  ])
  const allowed = (path: string) => canOpenAdminRoute(path, privilegeCodes) ? path : undefined
  const queue = reviewLinks(counts, privilegeCodes).filter(item => item.count)
  const pending = queue.reduce((total, item) => total + item.count, 0)
  const loanBalance = sum(loans.map(loan => loan.balance))
  const commodityBalances = commodities.map(request => sum([
    request.adminQuotedPrice ?? request.preferredBudget,
    -sum(request.repayments.map(payment => payment.amount)),
  ])).filter(value => value > 0)
  const currentMonth = formatPeriodLabel(current.period)
  const rows = current.rows
  const thrift = sum(rows.map(row => row.monthlySavings))
  const special = sum(rows.map(row => row.specialSavings))
  const charges = sum(rows.map(row => row.monthlyCharges))
  const fees = sum(rows.map(row => row.newMemberFee))
  const management = sum(rows.map(row => row.managementFee ?? 0))
  const newMembers = rows.filter(row => row.memberType === 'NEW').length
  const dataHref = allowed('/dashboard/member-data')
  const monthEnd = allowed('/dashboard/month-end')
  const loansHref = allowed('/dashboard/loans')
  const commodityHref = allowed('/dashboard/commodity') && (privilegeCodes ? '/dashboard/commodity?review=true' : '/dashboard/commodity')
  return (
    <div className="v-page admin-overview" data-testid="admin-overview">
      <header className="v-title">
        <h1>Overview</h1>
        <div className="v-title-actions">
          <span className="v-date">{currentMonth} {current.posted ? 'posted' : 'projected'}</span>
          <ReportLink privilegeCodes={privilegeCodes} />
        </div>
      </header>
      <div className="admin-overview-totals">
        {[
          { title: 'Total deductions', value: formatCurrency(current.totals.totalSavings), href: monthEnd },
          { title: 'Monthly savings', value: formatCurrency(thrift + special), href: dataHref },
          { title: 'Active members', value: activeMembers.toLocaleString('en-NG'), href: allowed('/dashboard/directory') },
        ].map(({ title, value, href }) => (
          <div key={title}>
            {href ? <Link href={href}>{title}<ArrowUpRight size={17} /></Link> : <span>{title}</span>}
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <div className="v-columns">
        <PayrollChart data={trends} />
        <div className="admin-tasks">
          {pending > 0 && (
            <section className="v-panel v-queue">
              <div className="v-head"><h2>Awaiting review</h2></div>
              <div>
                {queue.map(({ label, count, href }) => (
                  <Link key={href} href={href}>
                    <span>{label}</span><b data-pending>{count}</b><ChevronRight size={18} />
                  </Link>
                ))}
              </div>
            </section>
          )}
          <section className="v-panel v-queue">
            <div className="v-head"><h2>Outstanding balances</h2></div>
            <div>
              {[
                { name: 'Loans', count: loans.length, value: loanBalance, href: loansHref },
                { name: 'Commodity', count: commodityBalances.length, value: sum(commodityBalances), href: commodityHref },
              ].map(item => {
                const content = <><span>{item.name} ({item.count})</span><b>{formatCurrency(item.value)}</b></>
                return item.href
                  ? <Link href={item.href} key={item.name}>{content}<ChevronRight size={18} /></Link>
                  : <p key={item.name}>{content}</p>
              })}
            </div>
          </section>
        </div>
      </div>
      <section className="v-panel">
        <div className="v-head">
          <h2>Deduction breakdown</h2>
          {dataHref && <Link className="v-inline" href={dataHref}>Member data <ArrowUpRight size={17} /></Link>}
        </div>
        <p className="v-caption">{rows.length} on payroll{newMembers > 0 ? ', including ' + newMembers + ' new' : ''}</p>
        <dl className="admin-facts mt-4">
          <div><dt>Thrift savings</dt><dd>{formatCurrency(thrift)}</dd></div>
          <div><dt>Special savings</dt><dd>{formatCurrency(special)}</dd></div>
          <div><dt>Loan repayments</dt><dd>{formatCurrency(sum(rows.map(row => row.loanAmount)))}</dd></div>
          <div><dt>Commodity repayments</dt><dd>{formatCurrency(sum(rows.map(row => row.commodityAmount)))}</dd></div>
          <div><dt>Monthly fees</dt><dd>{formatCurrency(charges)}</dd></div>
          <div><dt>Form fees</dt><dd>{formatCurrency(fees)}</dd></div>
          {management > 0 && <div><dt>Management fees</dt><dd>{formatCurrency(management)}</dd></div>}
        </dl>
      </section>
    </div>
  )
}
