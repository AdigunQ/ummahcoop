import Link from 'next/link'
import { ArrowLeftRight, ArrowUpRight } from 'lucide-react'
import { workspaceLinks } from '@/components/dashboard/workspace-links'

export function AdminWorkspaceStart({ codes }: { codes: string[] }) {
  const groups = workspaceLinks(false, codes)
  return (
    <div className="v-page admin-overview">
      <header className="v-title">
        <h1>Your workspace</h1>
        <Link className="v-button" href="/dashboard?view=member">
          <ArrowLeftRight size={18} />Member account
        </Link>
      </header>
      {groups.map(group => {
        const pages = group.pages.filter(page => page.path)
        if (!pages.length) return null
        return (
          <section className="v-panel v-assigned" key={group.label}>
            <h2>{group.label}</h2>
            <div>
              {pages.map(({ href, label }) => (
                <Link className="v-link" href={href} key={href}>
                  <span>{label}</span><ArrowUpRight size={19} />
                </Link>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}
