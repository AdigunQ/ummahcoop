import { moneyView } from '@/lib/money'
import { AdminHeading, MemberLabel } from '@/components/admin/admin-ui'
import { AdminDataTable } from '@/components/admin/admin-data-table'
import Link from 'next/link'
import { getServerSession } from 'next-auth/next'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { formatCurrency, formatDateTime } from '@/lib/utils'
import { canAccessWithPrivileges, PRIVILEGE_CODES } from '@/lib/access'

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<{ page?: string; search?: string }> }) {
  const session = await getServerSession(authOptions)

  if (!session?.user?.email) {
    redirect('/login')
  }

  if (
    !session.user.id ||
    !(await canAccessWithPrivileges(
      { id: session.user.id, role: session.user.role },
      PRIVILEGE_CODES.VIEW_FINANCE
    ))
  ) {
    redirect('/dashboard')
  }

  const params = await searchParams
  const search = typeof params.search === 'string' ? params.search.trim() : ''
  const contains = { contains: search, mode: 'insensitive' as const }
  const where = search ? { OR: [
    { reference: contains }, { user: { staffId: contains } }, { user: { name: contains } },
  ] } : {}
  const perPage = 20
  const total = await prisma.transaction.count({ where })
  const lastPage = Math.max(1, Math.ceil(total / perPage))
  const page = Math.min(lastPage, Math.max(1, parseInt(params.page || '1', 10) || 1))
  const transactions = await prisma.transaction.findMany({
    where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * perPage, take: perPage,
    include: {
      user: { select: { name: true, email: true, staffId: true } },
      payment: { select: { status: true, type: true } },
    },
  }).then(moneyView)
  const href = (n: number) => '?' + new URLSearchParams({ page: String(n), search })
  const label = (value: string) => value[0] + value.slice(1).toLowerCase().replaceAll('_', ' ')
  return (
    <div className="admin-page">
      <AdminHeading title="Transactions" />
      <form role="search" className="admin-search-form" key={search}>
        <label className="admin-search">
          <input type="search" name="search" aria-label="Find transaction" placeholder="Name, Staff ID or reference" defaultValue={search} />
        </label>
        <button className="btn-primary">Find transactions</button>
        {search && <Link href="/dashboard/transactions" className="admin-inline-link">Clear search</Link>}
      </form>
      {!transactions.length ? <p className="admin-empty">{search ? 'No matching transactions.' : 'No transactions recorded.'}</p> :
        <AdminDataTable title="Transactions" searchable={false} columns={['Member', 'Date', 'Type', 'Status', 'Amount']}
          numeric={[4]} compact={[1, 2, 3]} rows={transactions.map(txn => ({
            key: txn.id, searchText: '',
            cells: [<MemberLabel key="member" name={txn.user?.name} staffId={txn.user?.staffId} />,
              formatDateTime(txn.createdAt), label(txn.type), label(txn.status), formatCurrency(txn.amount)],
            details: <dl className="admin-facts">
              <div><dt>Reference</dt><dd>{txn.reference}</dd></div>
              <div><dt>Transaction date</dt><dd>{formatDateTime(txn.createdAt)}</dd></div>
              <div><dt>Type</dt><dd>{label(txn.type)}</dd></div>
              <div><dt>Status</dt><dd>{label(txn.status)}</dd></div>
              {txn.user?.email && <div><dt>Email</dt><dd>{txn.user.email}</dd></div>}
              {txn.payment && <div><dt>{label(txn.payment.type)}</dt><dd>{label(txn.payment.status)}</dd></div>}
              {txn.description && <div><dt>Description</dt><dd>{txn.description}</dd></div>}
            </dl>,
          }))} />}
      {lastPage > 1 && <nav className="admin-more" aria-label="Transactions">
        {page > 1 && <Link className="btn-ghost" href={href(page - 1)}>Previous</Link>}
        <span>Page {page} of {lastPage}</span>
        {page < lastPage && <Link className="btn-ghost" href={href(page + 1)}>Next</Link>}
      </nav>}
    </div>
  )
}
