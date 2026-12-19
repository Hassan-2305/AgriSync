import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, Menu, PanelLeftClose, PanelLeftOpen, Search } from 'lucide-react'
import { LogoMark } from '../components/Logo'
import { NotificationBell } from '../components/global/NotificationBell'
import { ProfileMenu } from '../components/global/ProfileMenu'
import { useRouteMeta } from '../components/global/useRouteMeta'
import { formatDate } from '../utils/format'

const iconBtn = 'flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-ink-soft transition-colors duration-150 hover:bg-stone-200/70 hover:text-ink'
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

export function Topbar({ collapsed, onToggleCollapse, onOpenMenu, onOpenSearch, onOpenPreferences }) {
  const { title } = useRouteMeta()
  useEffect(() => { document.title = `${title} - KrishiFlow` }, [title])

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-1.5 border-b border-stone-200/90 bg-canvas/85 px-3 backdrop-blur-md sm:gap-2 sm:px-6">
      <span className="pointer-events-none absolute inset-x-0 -bottom-px h-px bg-gradient-to-r from-harvest/0 via-harvest/50 to-harvest/0" aria-hidden />
      <button type="button" className={`${iconBtn} lg:hidden`} onClick={onOpenMenu} aria-label="Open navigation menu"><Menu className="h-5 w-5" /></button>
      <button type="button" className={`${iconBtn} hidden lg:flex`} onClick={onToggleCollapse} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
        {collapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
      </button>
      <Link to="/" className="shrink-0 lg:hidden" aria-label="KrishiFlow home"><LogoMark className="h-7 w-7" /></Link>
      <p className="min-w-0 flex-1 truncate font-display text-[0.9375rem] font-bold tracking-[-0.02em] md:flex-none md:pr-2">{title}</p>

      <button
        type="button" onClick={onOpenSearch} aria-keyshortcuts="Control+K Meta+K" aria-label="Search and commands"
        className="ml-2 hidden h-10 min-w-0 flex-1 items-center gap-2.5 rounded-md border border-stone-300 bg-white/80 px-3 text-left text-sm text-ink-muted shadow-[inset_0_1px_2px_rgba(58,45,20,0.05)] transition-colors duration-150 hover:border-stone-400 hover:bg-white md:flex md:max-w-md"
      >
        <Search className="h-4 w-4 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 truncate">Search farmers, bookings, machines...</span>
        <kbd className="shrink-0 rounded border border-stone-300 bg-stone-50 px-1.5 py-0.5 font-sans text-[11px] font-semibold text-ink-muted">{isMac ? '\u2318 K' : 'Ctrl K'}</kbd>
      </button>

      <div className="ml-auto flex items-center gap-0.5 sm:gap-2">
        <button type="button" className={`${iconBtn} md:hidden`} onClick={onOpenSearch} aria-label="Search and commands"><Search className="h-5 w-5" /></button>
        <time className="num hidden items-center gap-2 rounded-full border border-stone-200 bg-white/70 py-1.5 pl-2.5 pr-3.5 text-xs font-semibold text-ink-soft shadow-sm xl:flex" dateTime={new Date().toISOString()}>
          <CalendarDays className="h-3.5 w-3.5 text-harvest-500" aria-hidden />{formatDate(new Date())}
        </time>
        <NotificationBell />
        <ProfileMenu onOpenPreferences={onOpenPreferences} onOpenSearch={onOpenSearch} />
      </div>
    </header>
  )
}
