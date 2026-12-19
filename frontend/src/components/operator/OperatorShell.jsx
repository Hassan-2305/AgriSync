import { CloudOff, Home, Loader2, RefreshCw, User } from 'lucide-react'
import { LogoMark } from '../Logo'
import { cn } from '../../utils/cn'

const TABS = [
  { key: 'jobs', label: 'Jobs', hi: 'काम', icon: Home },
  { key: 'sync', label: 'Sync', hi: 'सिंक', icon: RefreshCw },
  { key: 'me', label: 'Me', hi: 'मैं', icon: User },
]

/** Mobile-first frame for the operator workspace: slim header with connection state, bottom navigation. */
export function OperatorShell({ operatorName, online, syncing, pendingCount, attentionCount, tab, onTab, children }) {
  return (
    <div className="min-h-[100dvh] bg-canvas text-ink">
      <header className="sticky top-0 z-30 border-b border-forest-700 bg-forest text-white pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex h-14 max-w-lg items-center gap-3 px-4">
          <LogoMark className="h-8 w-8" />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate font-display text-base font-extrabold tracking-tight">Krishi<span className="text-harvest">Flow</span> Field</p>
            <p className="truncate text-xs font-medium text-white/70">{operatorName || 'Operator'}</p>
          </div>
          <span role="status" className={cn('flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-extrabold', online ? 'bg-white/15 text-white' : 'bg-harvest text-ink')}>
            {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : online ? <span className="h-2 w-2 rounded-full bg-leaf-300" aria-hidden /> : <CloudOff className="h-3.5 w-3.5" aria-hidden />}
            {syncing ? 'Syncing' : online ? 'Online' : 'Offline'}
            {pendingCount > 0 && <span className="num ml-0.5 rounded-full bg-white px-1.5 text-forest">{pendingCount}</span>}
          </span>
        </div>
        {!online && <p className="bg-harvest px-4 py-1.5 text-center text-sm font-bold text-ink">No internet. Keep working - everything is saved on this phone.</p>}
      </header>

      <main className="mx-auto max-w-lg px-4 pb-28 pt-4">{children}</main>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-stone-300 bg-white pb-[env(safe-area-inset-bottom)]">
        <ul className="mx-auto grid max-w-lg grid-cols-3">
          {TABS.map(({ key, label, hi, icon: Icon }) => {
            const active = tab === key
            const badge = key === 'sync' ? (attentionCount || pendingCount) : 0
            return (
              <li key={key}>
                <button type="button" onClick={() => onTab(key)} aria-current={active ? 'page' : undefined}
                  className={cn('relative flex min-h-[4rem] w-full flex-col items-center justify-center gap-0.5 text-sm font-bold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-harvest/60',
                    active ? 'text-forest' : 'text-ink-muted')}>
                  {active && <span className="absolute inset-x-6 top-0 h-1 rounded-b-full bg-forest" aria-hidden />}
                  <span className="relative"><Icon className="h-6 w-6" aria-hidden />
                    {badge > 0 && <span className={cn('num absolute -right-3 -top-2 min-w-[1.25rem] rounded-full px-1 text-center text-xs font-extrabold text-white', attentionCount ? 'bg-danger' : 'bg-harvest-600')}>{badge}</span>}
                  </span>
                  <span>{label} · {hi}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </nav>
    </div>
  )
}
