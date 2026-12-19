import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ChevronRight, LogOut, Menu, PanelLeftClose, PanelLeftOpen, User } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../components/ui'
import { useAuth } from '../services/auth'
import { PAGE_TITLES } from '../utils/constants'
import { formatDate, initials } from '../utils/format'

const iconBtn = 'flex h-10 w-10 items-center justify-center rounded-md text-ink-soft hover:bg-stone-200/70'

export function Topbar({ collapsed, onToggleCollapse, onOpenMenu }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { user, logout } = useAuth()
  const root = '/' + (pathname.split('/')[1] || '')
  const title = PAGE_TITLES[root] ?? 'Not found'

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-stone-200 bg-canvas/95 px-3 backdrop-blur-sm sm:px-6">
      <button type="button" className={`${iconBtn} lg:hidden`} onClick={onOpenMenu} aria-label="Open navigation menu"><Menu className="h-5 w-5" /></button>
      <button type="button" className={`${iconBtn} hidden lg:flex`} onClick={onToggleCollapse} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
        {collapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
      </button>

      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
        <Link to="/" className="hidden text-ink-muted hover:text-ink sm:inline">KrishiFlow</Link>
        <ChevronRight className="hidden h-3.5 w-3.5 text-ink-faint sm:inline" aria-hidden />
        <span className="truncate font-semibold" aria-current="page">{title}</span>
      </nav>

      <div className="ml-auto flex items-center gap-3">
        <time className="num hidden text-sm text-ink-muted md:block" dateTime={new Date().toISOString()}>{formatDate(new Date())}</time>
        <DropdownMenu>
          <DropdownMenuTrigger className="flex h-10 items-center gap-2 rounded-md px-1.5 hover:bg-stone-200/70" aria-label="Account menu">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-forest text-xs font-bold text-white">{initials(user?.full_name || user?.username)}</span>
            <span className="hidden max-w-[10rem] truncate text-sm font-semibold sm:block">{user?.full_name || user?.username}</span>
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
