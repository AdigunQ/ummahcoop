import {
  ArrowDownToLine, ArrowLeftRight, CalendarCheck, ChartNoAxesCombined,
  CircleUserRound, Files, FileUp, HandCoins, LayoutGrid, Package,
  ReceiptText, ScrollText, ShieldCheck, SlidersHorizontal, Table2,
  UserRoundCheck, UsersRound, WalletCards, type LucideIcon,
} from 'lucide-react'
import { canOpenAdminRoute } from '@/components/admin/overview-access'
import type { ReviewCounts } from './review-counts'

type Page = {
  path: string
  label: string
  icon: LucideIcon
  queue?: keyof ReviewCounts
  tone?: string
}
type Group = { label: string; pages: Page[] }

const overview = { path: '', label: 'Overview', icon: LayoutGrid }
const admin: Group[] = [
  { label: 'Workspace', pages: [
    overview,
    { path: '/analytics', label: 'Analytics', icon: ChartNoAxesCombined },
    { path: '/month-end', label: 'Month end', icon: CalendarCheck },
  ] },
  { label: 'Members', pages: [
    { path: '/member-data', label: 'Member data', icon: Table2 },
    { path: '/directory', label: 'Member directory', icon: UsersRound },
    { path: '/members', label: 'Approvals', icon: UserRoundCheck, queue: 'members', tone: 'green' },
    { path: '/import-members', label: 'Import members', icon: FileUp },
  ] },
  { label: 'Requests', pages: [
    { path: '/loans', label: 'Loans', icon: HandCoins, queue: 'loans', tone: 'blue' },
    { path: '/payments', label: 'Payments', icon: WalletCards, queue: 'payments', tone: 'amber' },
    { path: '/withdrawals', label: 'Withdrawals', icon: ArrowDownToLine, queue: 'withdrawals', tone: 'rose' },
    { path: '/commodity', label: 'Commodity', icon: Package, queue: 'commodity', tone: 'purple' },
    { path: '/savings-changes', label: 'Savings changes', icon: SlidersHorizontal, queue: 'savings', tone: 'green' },
  ] },
  { label: 'Finance', pages: [
    { path: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
    { path: '/vouchers', label: 'Reports', icon: Files },
    { path: '/finance-report', label: 'Monthly report', icon: ScrollText },
  ] },
  { label: 'Settings', pages: [
    { path: '/admin-access', label: 'Admin access', icon: ShieldCheck },
  ] },
]

export const memberActions: Page[] = [
  { path: '/savings-changes', label: 'Change savings', icon: SlidersHorizontal, tone: 'green' },
  { path: '/apply-loan', label: 'Apply for loan', icon: HandCoins, tone: 'blue' },
  { path: '/commodity', label: 'Request commodity', icon: Package, tone: 'amber' },
  { path: '/withdrawals', label: 'Withdraw funds', icon: ArrowDownToLine, tone: 'purple' },
]

const member: Group[] = [
  { label: 'My account', pages: [
    overview,
    { path: '/history', label: 'Transactions', icon: ArrowLeftRight },
    { path: '/my-loans', label: 'My loans', icon: ReceiptText },
    { path: '/profile', label: 'My profile', icon: CircleUserRound },
  ] },
  { label: 'Requests', pages: memberActions },
]

export function workspaceLinks(personal: boolean, codes?: string[]) {
  return (personal ? member : admin).map(group => ({
    label: group.label,
    pages: group.pages
      .filter(page => personal || !page.path || canOpenAdminRoute('/dashboard' + page.path, codes))
      .map(page => ({
        ...page,
        href: '/dashboard' + page.path + (codes && personal ? '?view=member'
          : codes && page.queue === 'commodity' ? '?review=true' : ''),
      })),
  })).filter(group => group.pages.length)
}

// Shared routes can render either a personal form or an admin review queue.
export function isPersonalWorkspace(
  role: string, codes: string[], path: string, view: string | null, review: string | null
) {
  if (role !== 'MEMBER') return false
  if (!codes.length || path === '/dashboard/delete-account') return true
  if (path === '/dashboard') return view === 'member'
  if (!member.some(group => group.pages.some(page => '/dashboard' + page.path === path))) return false
  if (view === 'member' || !canOpenAdminRoute(path, codes)) return true
  return path === '/dashboard/commodity' && review !== 'true'
}

const queueLabels = {
  members: 'New members', loans: 'Loan requests', payments: 'Payments',
  withdrawals: 'Withdrawals', commodity: 'Commodity requests', savings: 'Savings changes',
}

export function reviewLinks(counts: ReviewCounts, codes?: string[]) {
  return workspaceLinks(false, codes).flatMap(group => group.pages)
    .flatMap(page => page.queue ? [{ ...page, label: queueLabels[page.queue], count: counts[page.queue] }] : [])
    .sort((a, b) => b.count - a.count)
}
