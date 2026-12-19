import { Link, useLocation, useNavigate } from 'react-router-dom'
import { CalendarDays, ChevronRight, LogOut, Menu, PanelLeftClose, PanelLeftOpen, User } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../components/ui'
import { LogoMark } from '../components/Logo'
import { useAuth } from '../services/auth'
import { PAGE_TITLES } from '../utils/constants'
import { formatDate, initials } from '../utils/format'

const iconBtn = 'flex h-10 w-10 items-center justify-center rounded-md text-ink-soft transition-colors duration-150 hover:bg-stone-200/70 hover:text-ink'

export function Topbar({ collapsed, onToggleCollapse, onOpenMenu }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { user, logout } = useAuth()
  const root = '/' + (pathname.split('/')[1] || '')
  const title = PAGE_TITLES[root] ?? 'Not found'

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-stone-200/90 bg-canvas/85 px-3 backdrop-blur-md sm:px-6">
      <span className="pointer-events-none absolute inset-x-0 -bottom-px h-px bg-gradient-to-r from-harvest/0 via-harvest/50 to-harvest/0" aria-hidden />
      <button type="button" className={`${iconBtn} lg:hidden`} onClick={onOpenMenu} aria-label="Open navigation menu"><Menu className="h-5 w-5" /></button>
      <button type="button" className={`${iconBtn} hidden lg:flex`} onClick={onToggleCollapse} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
        {collapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
      </button>
      <Link to="/" className="mr-1 lg:hidden" aria-label="KrishiFlow home"><LogoMark className="h-7 w-7" /></Link>

      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
        <Link to="/" className="hidden text-ink-muted transition-colors hover:text-ink sm:inline">KrishiFlow</Link>
        <ChevronRight className="hidden h-3.5 w-3.5 text-ink-faint sm:inline" aria-hidden />
        <span className="truncate font-display text-[0.9375rem] font-bold tracking-[-0.02em]" aria-current="page">{title}</span>
      </nav>

      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        <time className="num hidden items-center gap-2 rounded-full border border-stone-200 bg-white/70 py-1.5 pl-2.5 pr-3.5 text-xs font-semibold text-ink-soft shadow-sm md:flex" dateTime={new Date().toISOString()}>
          <CalendarDays className="h-3.5 w-3.5 text-harvest-500" aria-hidden />{formatDate(new Date())}
        </time>
        <DropdownMenu>
          <DropdownMenuTrigger className="flex h-10 items-center gap-2.5 rounded-full border border-transparent py-1 pl-1 pr-1.5 transition-colors duration-150 hover:border-stone-200 hover:bg-white/70 data-[state=open]:border-stone-200 data-[state=open]:bg-white sm:pr-3" aria-label="Account menu">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-forest-500 to-forest-700 text-xs font-bold text-white ring-2 ring-white">{initials(user?.full_name || user?.username)}</span>
            <span className="hidden min-w-0 text-left leading-tight sm:block">
              <span className="block max-w-[10rem] truncate text-sm font-semibold">{user?.full_name || user?.username}</span>
              <span className="block text-[11px] capitalize text-ink-muted">{user?.role}</span>
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-60">
            <div className="px-2.5 py-2">
              <p className="text-sm font-semibold">{user?.full_name || user?.username}</p>
              <p className="text-xs capitalize text-ink-muted">{user?.role} - @{user?.username}</p>
              {user?.email && <p className="truncate text-xs text-ink-muted">{user.email}</p>}
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Account</DropdownMenuLabel>
            <DropdownMenuItem icon={<User />} onSelect={() => navigate('/farmers')}>Go to farmers</DropdownMenuItem>
            <DropdownMenuItem icon={<LogOut />} danger onSelect={logout}>Sign out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}
