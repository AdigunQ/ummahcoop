import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { PRIVILEGE_CODES as P } from '../src/lib/privileges'
import { MemberDashboard } from '../src/components/dashboard/member-dashboard'
import { MemberComparison, MemberLedger, recordedPair } from '../src/components/member/monthly-ledger'
import { BalanceStrip } from '../src/components/member/account-ui'
import { PayrollChart } from '../src/components/dashboard/payroll-chart'
import { SavingsCard } from '../src/components/dashboard/snapshot'
import { monthlyReport } from '../src/components/admin/monthly-report'
import { ledgerFees, ledgerStatus } from '../src/components/admin/monthly-ledger'
import { commodityAmounts, commodityName } from '../src/lib/commodity-display'
import { isPersonalWorkspace, workspaceLinks, reviewLinks } from '../src/components/dashboard/workspace-links'

test('staff see only the review queues they can open, with pending items first', () => {
  const counts = { members: 1, payments: 3, loans: 5, commodity: 4, savings: 0, withdrawals: 0 }
  assert.deepEqual(reviewLinks(counts, [P.VIEW_ANALYTICS]), [])
  const links = reviewLinks(counts, [P.EDIT_MEMBERS, P.REVIEW_COMMODITY, P.APPROVE_MEMBERS])
  assert.deepEqual(links.map(link => [link.href, link.count]), [
    ['/dashboard/commodity?review=true', 4],
    ['/dashboard/members', 1],
    ['/dashboard/savings-changes', 0],
  ])
  assert.equal(reviewLinks(counts).length, 6)
  assert.ok(!workspaceLinks(false, [P.APPROVE_MEMBERS]).flatMap(group => group.pages)
    .some(link => link.href === '/dashboard/month-end'))
})

test('personal shortcuts stay in personal mode for delegated admins', () => {
  const pages = workspaceLinks(true, [P.EDIT_MEMBERS]).flatMap(group => group.pages)
  assert.ok(pages.every(page => page.href.endsWith('?view=member') && !page.queue))
  assert.ok(pages.some(page => page.href === '/dashboard/commodity?view=member'))
  assert.ok(!pages.some(page => page.href.includes('/directory')))
})

test('monthly comparison identifies projections and posted amounts without rounding exact values', () => {
  const january = {
    period: '2026-01', label: 'Jan 2026', status: 'Posted' as const, savingsBasis: 10000,
    voucherTotal: 10100.25, chargeRevenue: 100.25, newMemberFeeRevenue: 0,
  }
  const html = renderToStaticMarkup(<PayrollChart data={[
    january, { ...january, period: '2026-02', label: 'Feb 2026', status: 'Projected' },
  ]} />)
  assert.match(html, /Jan 2026 Posted Total deductions ₦10,100.25 Savings ₦10,000/)
  assert.match(html, /Feb 2026 Projected Total deductions ₦10,100.25 Savings ₦10,000/)
  assert.match(renderToStaticMarkup(<PayrollChart data={[]} />), /No deductions/)
})

test('privacy mode removes formatted balances from the card', () => {
  const html = renderToStaticMarkup(<SavingsCard title="Balance" thrift={20000} special={10000} monthlyThrift={20000} monthlySpecial={10000} hidden />)
  assert.doesNotMatch(html, /₦|20,000|10,000|30,000/)
  assert.equal(html.match(/••••••/g)?.length, 6)
})

const member: React.ComponentProps<typeof MemberDashboard> = {
  user: {
    name: 'Test Member', status: 'ACTIVE', staffId: '001700',
    createdAt: '2026-04-01T12:00:00Z', balance: 160000, specialBalance: 0,
    monthlyContribution: 20000, specialContribution: 0,
  },
  isPrivileged: true,
  deductions: [{
    period: '2026-11', savings: 20000, thriftSavings: 20000, specialSavings: 0,
    loan: 21000, commodity: 10000, managementFee: 0, newMemberFee: 0, charges: 100,
    total: 51100, memberType: 'OLD',
  }],
  loanSummary: {
    approvedCount: 1, approvedAmount: 60000, charges: 3000, paidAmount: 42000,
    outstandingAmount: 21000, repaymentStartPeriod: '2026-10',
  },
  commoditySummary: {
    commodityCount: 1, commodityCollected: 40000, commodityPaid: 20000,
    commodityOutstanding: 20000, commodityRepaymentStartPeriod: '2026-10', ledgerPeriod: '2026-11',
  },
  recentPayments: [], recentLoans: [], recentCommodities: [],
}

test('member overview distinguishes savings from monthly totals, charges and remaining debts', () => {
  const html = renderToStaticMarkup(<MemberDashboard {...member} />)
  assert.match(html, /Staff ID 001700/)
  assert.match(html, /data-testid="total-savings">₦160,000/)
  const text = html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
  assert.match(text, /Month Savings Loan Commodity Fees Total/)
  assert.match(text, /Nov 2026 ₦20,000 ₦21,000 ₦10,000 ₦100 ₦51,100/)
  assert.match(html, /Admin fee<\/dt><dd>₦3,000/)
  assert.match(html, /Repaid<\/dt><dd>₦42,000/)
  assert.match(text, /Outstanding ₦21,000/)
  assert.match(text, /Outstanding ₦20,000/)
  assert.doesNotMatch(text, /Compare months/)
  assert.ok(html.includes('/dashboard/history?view=member'))
})

test('first savings uses the earliest savings entry, not the joining date or a fee-only month', () => {
  const deductions = [
    ...member.deductions,
    { ...member.deductions[0], period: '2026-06' },
    { ...member.deductions[0], period: '2026-05', savings: 0, thriftSavings: 0, loan: 0, commodity: 0, total: 100 },
  ]
  const html = renderToStaticMarkup(<MemberDashboard {...member} deductions={deductions} />)
  assert.match(html, /Joined Apr 2026/)
  assert.match(html, /First savings: Jun 2026/)
})

test('pending applications never render balances or payment actions', () => {
  const html = renderToStaticMarkup(<MemberDashboard {...member} user={{ ...member.user, status: 'PENDING' }} />)
  assert.match(html, /Membership under review/)
  assert.doesNotMatch(html, /₦|Download statement|Repayments/)
})

test('the ledger hides all amounts and does not imply a missing month was a zero deduction', () => {
  const html = renderToStaticMarkup(<MemberLedger entries={member.deductions} money={() => 'Hidden'} />)
  assert.doesNotMatch(html, /₦|51,100|20,000/)
  assert.equal(html.match(/Hidden/g)?.length, 5)
  assert.equal(recordedPair([], '', ''), null)
  assert.equal(recordedPair(member.deductions, '2026-10', '2026-11'), null)
})

test('members can compare recorded deductions across a gap without counting repayments as savings', () => {
  const november = member.deductions[0]
  const september = { ...november, period: '2026-09', loan: 0, commodity: 0, total: 20100 }
  const entries = [november, september]
  const pair = recordedPair(entries, '2026-10', '2026-11')
  assert.ok(pair)
  assert.equal(pair.earlier, september)
  assert.equal(pair.later, november)
  const html = renderToStaticMarkup(<MemberComparison entries={entries} pair={pair} onChange={() => {}} />)
  const text = html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
  assert.doesNotMatch(text, /Oct 2026/)
  assert.match(text, /Net change \+₦31,000/)
  assert.match(text, /Thrift savings ₦20,000 ₦20,000 No change/)
  assert.match(text, /Loan repayment \+₦21,000/)
  assert.match(text, /Commodity repayment \+₦10,000/)
  assert.match(text, /Monthly fee ₦100 ₦100 No change/)
  const overview = renderToStaticMarkup(<MemberDashboard {...member} deductions={entries} />)
  assert.ok(overview.includes('/dashboard/history?view=member&amp;period=2026-11&amp;compare=2026-09'))
})

test('loan summaries keep the admin fee separate and never present unknown principal as zero', () => {
  const html = renderToStaticMarkup(<BalanceStrip collected={60000} charges={3000} paid={42000} outstanding={21000} />)
  assert.match(html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '), /Amount received ₦60,000 Admin fee ₦3,000 Repaid ₦42,000 Outstanding ₦21,000/)
  const unknown = renderToStaticMarkup(<BalanceStrip collected={0} paid={10000} outstanding={0} />)
  assert.equal(unknown.match(/Not recorded/g)?.length, 2)
  assert.doesNotMatch(unknown, /₦0/)
})

test('the navigation reflects the actual workspace for each shared route', () => {
  const personal = (path: string, view: string | null = null, review: string | null = null) =>
    isPersonalWorkspace('MEMBER', [P.REVIEW_COMMODITY, P.EDIT_MEMBERS], '/dashboard/' + path, view, review)
  assert.equal(personal('withdrawals'), true)
  assert.equal(personal('savings-changes'), false)
  assert.equal(personal('savings-changes', 'member'), true)
  assert.equal(personal('commodity'), true)
  assert.equal(personal('commodity', null, 'true'), false)
  assert.equal(personal('commodity', 'member', 'true'), true)
  assert.equal(personal('directory', 'member'), false)
  assert.equal(isPersonalWorkspace('ADMIN', [], '/dashboard/withdrawals', 'member', null), false)
})

test('commodity records use the item name and actual receipts, not the requested budget', () => {
  const item = { itemCategory: 'Appliance', itemModel: 'Mini fridge' }
  assert.equal(commodityName(item), 'Mini fridge')
  assert.equal(commodityName({ ...item, itemModel: 'Open Request' }), 'Appliance')
  assert.equal(commodityName({ ...item, notes: item.itemModel }), 'Appliance')
  const payments = [{ amount: 10000.1 }, { amount: 10000.2 }]
  assert.deepEqual(commodityAmounts(40000, payments), { paid: 20000.3, outstanding: 19999.7 })
  assert.deepEqual(commodityAmounts(null, payments), { paid: 20000.3, outstanding: null })
  assert.equal(commodityAmounts(20000.3, payments).outstanding, 0)
})

test('period labels and combined fees agree across the ledger and reports', () => {
  const month = '2026-12'
  assert.equal(ledgerStatus('2026-10', month, true, true), 'Posted')
  assert.equal(ledgerStatus('2026-11', month, false, true), 'Saved')
  assert.equal(ledgerStatus(month, month, false, true), 'Projected')
  assert.equal(ledgerStatus('2027-01', month, false, false), 'Scheduled')
  assert.equal(ledgerFees({ monthlyCharges: 100, newMemberFee: 1000, managementFee: 25.75 }), 1125.75)
})

test('monthly report uses the payroll amount once and retains unmatched rows and direct payments', () => {
  const account = {
    id: 'member', name: 'Example', staffId: '00123', department: null,
    payments: [{ amount: 5000 }], loans: [{
      monthlyPayment: 20000, balance: 31000, disbursementBankName: null,
      disbursementAccountNumber: null, disbursementAccountName: null,
    }],
  }
  const report = monthlyReport([
    { name: account.name, staffId: '00123', monthlySavings: 10000.25, loanAmount: 15000 },
    { name: 'Imported', staffId: '123', monthlySavings: 0, loanAmount: 1234.56 },
  ], [
    account,
    { ...account, id: 'later', staffId: '222', payments: [], loans: [] },
    { ...account, id: 'direct', staffId: '333', loans: [] },
  ])
  assert.equal(report.monthlySavingsTotal, 10000.25)
  assert.equal(report.monthlyLoanDeductionTotal, 16234.56)
  assert.deepEqual(report.activeSavers.map(row => row.staffId), ['00123'])
  const find = (id: string) => report.loanReportRows.find(row => row.staffId === id)!
  assert.equal(find('00123').deduction, 15000)
  assert.equal(find('00123').directPaid, 5000)
  assert.equal(find('123').balance, null)
  assert.equal(find('333').deduction, 0)
  assert.equal(find('333').directPaid, 5000)
})
