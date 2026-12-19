import { useEffect, useId } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { ChevronDown, LogOut, Search } from 'lucide-react'
import { Logo } from '../components/Logo'
import { useAuth } from '../services/auth'
import { useAsync } from '../hooks/useAsync'
import { getDashboard } from '../services/dashboard'
import { NAV_GROUPS } from '../utils/constants'
import { initials } from '../utils/format'
import { cn } from '../utils/cn'
import { useLocalStorage } from '../hooks/useLocalStorage'

/** Topographic furrow texture for the sidebar: tilted rolling contour lines, very low contrast. */
function SidebarTexture() {
  const id = useId()
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true" preserveAspectRatio="xMidYMax slice" viewBox="0 0 256 800">
      <defs>
        <linearGradient id={`${id}-fade`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0.5" />
          <stop offset="1" stopColor="#fff" stopOpacity="1" />
        </linearGradient>
        <mask id={`${id}-m`}><rect width="256" height="800" fill={`url(#${id}-fade)`} /></mask>
        <radialGradient id={`${id}-glow`} cx="0.5" cy="1" r="0.8">
          <stop offset="0" stopColor="#729B50" stopOpacity="0.28" />
          <stop offset="1" stopColor="#729B50" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="256" height="800" fill={`url(#${id}-glow)`} />
      <g mask={`url(#${id}-m)`} fill="none" stroke="#fff" strokeOpacity="0.09" strokeWidth="1" vectorEffect="non-scaling-stroke">
        {Array.from({ length: 26 }, (_, i) => {
          const y = 300 + i * 22
          return <path key={i} d={`M-20 ${y + 30} C 50 ${y - 18}, 120 ${y + 42}, 190 ${y} S 250 ${y - 22}, 290 ${y - 6}`} vectorEffect="non-scaling-stroke" />
        })}
      </g>
    </svg>
  )
}

function LiveStatus({ collapsed }) {
  const { data, reload } = useAsync(getDashboard)
  useEffect(() => {
    const t = setInterval(() => reload({ silent: true }), 60000)
    return () => clearInterval(t)
  }, [reload])
  if (!data) return null
  const free = data.totals.equipment_available
  const pending = data.totals.pending
  if (collapsed) {
    return <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-md border border-white/10 bg-white/10 text-xs font-bold text-white num" title={`${free} machines free, ${pending} pending`}>{free}</div>
  }
  return (
    <div className="rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 shadow-inset backdrop-blur-sm" aria-live="polite">
      <p className="flex items-center gap-2 text-xs font-semibold text-white">
        <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full rounded-full bg-leaf-300 opacity-60 motion-safe:animate-ping" /><span className="relative inline-flex h-2 w-2 rounded-full bg-leaf-300" /></span>
        <span className="num font-display text-sm font-extrabold tracking-tight">{free}</span> machines free now
      </p>
      <p className="mt-0.5 pl-4 text-xs text-white/65"><span className="num">{pending}</span> {pending === 1 ? 'request' : 'requests'} pending</p>
    </div>
  )
}

/** Sidebar body, shared by the desktop rail and the mobile drawer. */
export function SidebarContent({ collapsed = false, onNavigate, onSearch }) {
  const { user, isManager, logout } = useAuth()
  const { pathname } = useLocation()
  // Sections can be folded (remembered per browser); the section holding the open page is never hidden.
  const [folded, setFolded] = useLocalStorage('kf_nav_folded', {})
  const toggle = (label) => setFolded((f) => ({ ...f, [label]: !f[label] }))
  const root = '/' + (pathname.split('/')[1] || '')
  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-gradient-to-b from-forest-800 via-forest to-forest-700 text-white">
      <SidebarTexture />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-px bg-gradient-to-b from-white/0 via-white/15 to-white/5" aria-hidden />

      <div className={cn('relative flex h-16 shrink-0 items-center', collapsed ? 'justify-center' : 'px-5')}>
        <Logo collapsed={collapsed} />
        <span className="absolute inset-x-4 bottom-0 h-px bg-gradient-to-r from-white/0 via-white/15 to-white/0" aria-hidden />
      </div>

      <nav aria-label="Main" className="thin-scroll relative flex-1 overflow-y-auto px-3 py-5">
        {onSearch && !collapsed && (
          <button type="button" onClick={onSearch} className="mb-5 flex h-10 w-full items-center gap-3 rounded-md border border-white/15 bg-white/[0.07] px-3 text-sm text-white/75 outline-none transition-colors hover:bg-white/[0.12] hover:text-white focus-visible:ring-2 focus-visible:ring-harvest lg:hidden">
            <Search className="h-4 w-4" aria-hidden /> Search and commands
          </button>
        )}
        {NAV_GROUPS.map((group) => {
          const items = group.items.filter((i) => isManager || !i.managerOnly)
          if (!items.length) return null
          const holdsActive = items.some((i) => (i.end ? pathname === i.to : root === i.to))
          const isFolded = !collapsed && folded[group.label] && !holdsActive
          const listId = `nav-${group.label.replace(/\W+/g, '-')}`
          return (
            <div key={group.label} className="mb-5">
              {!collapsed ? (
                <button
                  type="button" onClick={() => toggle(group.label)} aria-expanded={!isFolded} aria-controls={listId}
                  className="mb-1.5 flex h-8 w-full items-center gap-2 rounded px-3 text-[10.5px] font-bold uppercase tracking-[0.16em] text-white/60 outline-none transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-harvest"
                >
                  {group.label}<span className="h-px flex-1 bg-white/10" aria-hidden />
                  <ChevronDown className={cn('h-3.5 w-3.5 transition-transform duration-150', isFolded && '-rotate-90')} aria-hidden />
                </button>
              ) : <span className="mx-auto mb-2 block h-px w-6 bg-white/10" aria-hidden />}
              <ul id={listId} hidden={isFolded} className="space-y-0.5">
                {items.map(({ to, label, icon: Icon, end }) => (
                  <li key={to}>
                    <NavLink
                      to={to} end={end} onClick={onNavigate} title={collapsed ? label : undefined}
                      className={({ isActive }) => cn(
                        'group relative flex h-10 items-center gap-3 rounded-md text-sm font-medium outline-none transition-[background-color,color] duration-150',
                        'focus-visible:ring-2 focus-visible:ring-harvest focus-visible:ring-offset-0',
                        collapsed ? 'justify-center' : 'px-3',
                        isActive ? 'bg-gradient-to-r from-white/[0.17] to-white/[0.06] text-white shadow-inset' : 'text-white/75 hover:bg-white/[0.08] hover:text-white',
                      )}
                    >
                      {({ isActive }) => (<>
                        <span className={cn('absolute -left-3 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-harvest transition-opacity duration-150', isActive ? 'opacity-100' : 'opacity-0')} aria-hidden />
                        <Icon className={cn('h-[18px] w-[18px] shrink-0 transition-colors', isActive ? 'text-harvest-300' : 'text-white/65 group-hover:text-white')} strokeWidth={isActive ? 2.2 : 1.8} aria-hidden />
                        {collapsed ? <span className="sr-only">{label}</span> : label}
                      </>)}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </nav>

      <div className="relative shrink-0 space-y-3 p-3">
        <span className="absolute inset-x-4 top-0 h-px bg-gradient-to-r from-white/0 via-white/15 to-white/0" aria-hidden />
        <LiveStatus collapsed={collapsed} />
        {!collapsed && (
          <div className="px-1">
            <p className="text-xs font-semibold text-white">Dharti Agri Rentals</p>
            <p className="text-xs text-white/60">Indore, Madhya Pradesh</p>
          </div>
        )}
        <div className={cn('flex items-center gap-2.5 rounded-md', collapsed ? 'flex-col' : 'px-1')}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-harvest-300 to-harvest text-xs font-bold text-ink ring-2 ring-white/20" aria-hidden>{initials(user?.full_name || user?.username)}</span>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{user?.full_name || user?.username}</p>
              <p className="text-xs capitalize text-white/60">{user?.role}</p>
            </div>
          )}
          <button type="button" onClick={logout} aria-label="Sign out" title="Sign out" className="flex h-10 w-10 items-center justify-center rounded-md text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-offset-0">
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  )
}
