'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { signOut } from 'next-auth/react'
import {
  ArrowLeftRight, ArrowUpRight, Bell, CheckCheck, ChevronDown, CircleUserRound,
  LogOut, Menu, PanelLeft, Search, UserRoundMinus, X,
} from 'lucide-react'
import { UmmahWordmark } from '@/components/brand/ummah-logo'
import { ThemeToggle } from '@/components/theme-toggle'
import { getInitials } from '@/lib/utils'
import type { ReviewCounts } from './review-counts'
import { isPersonalWorkspace, workspaceLinks } from './workspace-links'

interface NavProps {
  name: string | null
  role: string
  privilegeCodes: string[]
  adminBadges?: Partial<ReviewCounts>
}

type Panel = 'search' | 'menu' | 'account' | 'reviews'

export function DashboardNav({ name, role, privilegeCodes, adminBadges }: NavProps) {
  const pathname = usePathname()
  const params = useSearchParams()
  const [panel, setPanel] = useState<Panel | null>(null)
  const [query, setQuery] = useState('')
  const [compact, setCompact] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const dual = role === 'MEMBER' && privilegeCodes.length > 0
  const personal = isPersonalWorkspace(role, privilegeCodes, pathname, params.get('view'), params.get('review'))
  const groups = workspaceLinks(personal, dual ? privilegeCodes : undefined)
  const pages = groups.flatMap(g => g.pages)
  const current = pages.find(page => {
    const path = page.href.split('?')[0]
    return path === pathname || (page.path && pathname.startsWith(path + '/'))
  })
  const home = pages[0].href
  const reviews = pages.filter(page => page.queue && (adminBadges?.[page.queue] ?? 0) > 0)
  const count = reviews.reduce((total, page) => total + (adminBadges?.[page.queue!] ?? 0), 0)
  const roleLabel = personal ? 'Member' : 'Administrator'
  const close = () => setPanel(null)

  useEffect(() => { setPanel(null) }, [pathname, params])

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        if (document.querySelector('dialog[open]')) return
        setPanel('search')
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])

  useEffect(() => {
    const box = dialog.current
    if (!panel || !box) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    box.showModal()
    if (panel === 'search') input.current?.focus()
    return () => {
      box.close()
      document.body.style.overflow = previous
      setQuery('')
    }
  }, [panel])

  const switchLink = dual && (
    <Link className="v-switch" href={personal ? '/dashboard' : '/dashboard?view=member'}
      aria-label={personal ? 'Switch to admin view' : 'Switch to member view'}
      title={personal ? 'Switch to admin view' : 'Switch to member view'}
      data-testid={personal ? 'switch-to-admin-view' : 'switch-to-member-view'} onClick={close}>
      <ArrowLeftRight size={19} /> <span>Switch to {personal ? 'admin' : 'member'}</span>
    </Link>
  )

  function navigation(mobile: boolean) {
    return <>
      <div className="v-brand">
        <Link className="v-wordmark" href={home} aria-label="Ummah Coop overview" onClick={close}>
          <UmmahWordmark />
        </Link>
        {mobile && <button type="button" className="v-icon" onClick={close} aria-label="Close navigation"><X /></button>}
      </div>
      {switchLink}
      <nav aria-label={personal ? 'Member navigation' : 'Admin navigation'}>
        {groups.map(group => (
          <div key={group.label} className="v-group" role="group" aria-label={group.label}>
            {group.pages.map(page => {
              const pending = page.queue && adminBadges?.[page.queue]
              return (
                <Link key={page.href} className="v-link" href={page.href} onClick={close}
                  title={!mobile && compact ? page.label : undefined} aria-label={page.label}
                  aria-current={page === current ? 'page' : undefined}
                  data-testid={'nav-' + (page.path.slice(1) || 'dashboard')}>
                  <page.icon size={20} />
                  <span>{page.label}</span>
                  {!!pending && <b>{pending}</b>}
                </Link>
              )
            })}
          </div>
        ))}
      </nav>
      <div className="v-nav-foot">
        <button type="button" className="v-link" aria-label="Sign out" title="Sign out"
          data-testid="nav-sign-out" onClick={() => signOut({ callbackUrl: '/login' })}>
          <LogOut size={20} /><span>Sign out</span>
        </button>
      </div>
    </>
  }

  const results = pages.filter(page => (page.label + ' ' + page.path).toLowerCase().includes(query.toLowerCase().trim()))
  const panelTitle = panel === 'search' ? 'Find a page' : panel === 'account' ? 'My account' : 'Pending reviews'

  return <>
    <a href="#workspace-content" className="v-skip">Skip to content</a>
    <aside className="v-rail" data-compact={compact}>{navigation(false)}</aside>
    <header className="v-top">
      <div className="v-crumb">
        <button type="button" className="v-icon v-desktop" onClick={() => setCompact(!compact)}
          aria-expanded={!compact} aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}>
          <PanelLeft size={21} />
        </button>
        <button type="button" className="v-icon v-mobile" aria-label="Open navigation"
          aria-expanded={panel === 'menu'} data-testid="mobile-menu-toggle" onClick={() => setPanel('menu')}>
          <Menu size={23} />
        </button>
        <Link href={home}>{personal ? 'My account' : 'Administration'}</Link>
      </div>
      <div className="v-tools">
        <button type="button" className="v-search" onClick={() => setPanel('search')} aria-label="Find a page">
          <Search size={19} /><span>Search pages</span><kbd>Ctrl K</kbd>
        </button>
        <ThemeToggle data-testid="sidebar-theme-toggle" className="v-icon" />
        {!personal && pages.some(page => page.queue) && (
          <button type="button" className="v-icon v-alert" aria-label={adminBadges ? count + ' pending reviews' : 'Reviews'}
            onClick={() => setPanel('reviews')}>
            <Bell size={21} />{count > 0 && <i />}
          </button>
        )}
        <button type="button" className="v-account" aria-label="Open account options" onClick={() => setPanel('account')}>
          <span className="v-avatar">{getInitials(name)}</span>
          <span><strong>{name || roleLabel}</strong><small>{roleLabel}</small></span>
          <ChevronDown size={16} />
        </button>
      </div>
    </header>
    <dialog ref={dialog} className={'v-dialog ' + (panel === 'menu' ? 'v-drawer' : '')}
      aria-label={panel === 'menu' ? 'Navigation' : panelTitle} onCancel={close}
      onClick={event => { if (event.target === dialog.current) close() }}>
      {panel === 'menu' ? <div className="v-rail">{navigation(true)}</div> : panel && (
        <div className="v-dialog-content">
          <div className="v-head">
            <h2>{panelTitle}</h2>
            <button type="button" className="v-icon" onClick={close} aria-label="Close"><X size={21} /></button>
          </div>
          {panel === 'search' && (
            <label className="v-search-input">
              <Search size={20} />
              <input ref={input} type="search" value={query} aria-label="Search pages" placeholder="Search pages"
                onChange={event => setQuery(event.target.value)} />
            </label>
          )}
          {panel === 'account' ? <>
            <div className="v-identity"><span className="v-avatar">{getInitials(name)}</span>{name || roleLabel}</div>
            {switchLink}
            {personal && <>
              <Link className="v-link" href={pages.find(p => p.path === '/profile')!.href} onClick={close}>
                <CircleUserRound size={20} />My profile
              </Link>
              <Link className="v-link" href="/dashboard/delete-account?view=member" data-testid="nav-delete-account" onClick={close}>
                <UserRoundMinus size={20} />Membership closure
              </Link>
            </>}
            <button type="button" className="v-link" onClick={() => signOut({ callbackUrl: '/login' })}>
              <LogOut size={20} />Sign out
            </button>
          </> : <>
            {(panel === 'search' ? results : reviews).map(page => (
              <Link key={page.href} className="v-link" href={page.href} onClick={close}>
                <page.icon size={20} /><span>{page.label}</span>
                {page.queue && !!adminBadges?.[page.queue] && <b>{adminBadges[page.queue]}</b>}
                <ArrowUpRight size={17} />
              </Link>
            ))}
            {panel === 'search' && !results.length && <p>No pages match your search.</p>}
            {panel === 'reviews' && !reviews.length && (adminBadges
              ? <p><CheckCheck size={20} /> No pending reviews.</p> : <p>Review counts are unavailable.</p>)}
          </>}
        </div>
      )}
    </dialog>
  </>
}
