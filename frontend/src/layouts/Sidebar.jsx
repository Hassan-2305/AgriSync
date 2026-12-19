import { NavLink } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { Logo } from '../components/Logo'
import { Furrow } from '../components/ui'
import { useAuth } from '../services/auth'
import { useAsync } from '../hooks/useAsync'
import { getDashboard } from '../services/dashboard'
import { NAV_GROUPS } from '../utils/constants'
import { initials } from '../utils/format'
import { cn } from '../utils/cn'
import { useEffect } from 'react'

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
    return <div className="mx-auto flex h-9 w-9 items-center justify-center rounded bg-white/10 text-xs font-bold text-white num" title={`${free} machines free, ${pending} pending`}>{free}</div>
  }
  return (
    <div className="rounded-md border border-white/10 bg-white/5 px-3 py-2.5" aria-live="polite">
      <p className="flex items-center gap-2 text-xs font-semibold text-white">
        <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full rounded-full bg-leaf-300 opacity-60 motion-safe:animate-ping" /><span className="relative inline-flex h-2 w-2 rounded-full bg-leaf-300" /></span>
        <span className="num">{free}</span> machines free now
      </p>
      <p className="mt-0.5 pl-4 text-xs text-white/60"><span className="num">{pending}</span> {pending === 1 ? "request" : "requests"} pending</p>
    </div>
  )
}

/** Sidebar body, shared by the desktop rail and the mobile drawer. */
export function SidebarContent({ collapsed = false, onNavigate }) {
  const { user, isManager, logout } = useAuth()
  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-forest text-white">
      <div className={cn('flex h-16 shrink-0 items-center border-b border-white/10', collapsed ? 'justify-center' : 'px-5')}>
        <Logo collapsed={collapsed} />
      </div>

      <nav aria-label="Main" className="thin-scroll flex-1 overflow-y-auto px-3 py-4">
        {NAV_GROUPS.map((group) => {
          const items = group.items.filter((i) => isManager || !i.managerOnly)
          if (!items.length) return null
          return (
            <div key={group.label} className="mb-5">
              {!collapsed && <p className="micro-label mb-1.5 px-2 !text-white/50">{group.label}</p>}
              <ul className="space-y-0.5">
                {items.map(({ to, label, icon: Icon, end }) => (
                  <li key={to}>
                    <NavLink
                      to={to} end={end} onClick={onNavigate} title={collapsed ? label : undefined}
                      className={({ isActive }) => cn(
                        'relative flex h-10 items-center gap-3 rounded-md text-sm font-medium transition-colors duration-150',
                        collapsed ? 'justify-center' : 'px-3',
                        isActive ? 'bg-white/15 text-white' : 'text-white/70 hover:bg-white/10 hover:text-white',
                      )}
                    >
                      {({ isActive }) => (<>
                        {isActive && <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-harvest" aria-hidden />}
                        <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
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

      <div className="relative shrink-0 space-y-3 border-t border-white/10 p-3">
        <Furrow className="text-white/10" lines={10} amplitude={12} />
        <div className="relative space-y-3">
          <LiveStatus collapsed={collapsed} />
          {!collapsed && (
            <div className="px-1">
              <p className="text-xs font-semibold text-white">Dharti Agri Rentals</p>
              <p className="text-xs text-white/55">Indore, Madhya Pradesh</p>
            </div>
          )}
          <div className={cn('flex items-center gap-2.5 rounded-md', collapsed ? 'flex-col' : 'px-1')}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-harvest text-xs font-bold text-ink" aria-hidden>{initials(user?.full_name || user?.username)}</span>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{user?.full_name || user?.username}</p>
                <p className="text-xs capitalize text-white/55">{user?.role}</p>
              </div>
            )}
            <button type="button" onClick={logout} aria-label="Sign out" title="Sign out" className="flex h-10 w-10 items-center justify-center rounded-md text-white/70 hover:bg-white/10 hover:text-white">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
