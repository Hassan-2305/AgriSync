import { useState } from 'react'
import { AlertOctagon, AlertTriangle, ChevronDown, Info, RefreshCw, Sparkles } from 'lucide-react'
import { Button, Skeleton } from '../ui'
import { cn } from '../../utils/cn'
import { formatDateTime } from '../../utils/format'

const SEV = {
  critical: { icon: AlertOctagon, bar: 'bg-danger', text: 'text-danger' },
  warning: { icon: AlertTriangle, bar: 'bg-harvest', text: 'text-warning' },
  info: { icon: Info, bar: 'bg-forest-400', text: 'text-info' },
}

/** KrishiFlow Autopilot: recommendations computed by the backend from the live queue, fleet, leave and schedule. */
export function AutopilotPanel({ data, loading, error, onReload, onAction, busyId }) {
  const [open, setOpen] = useState(true)
  const recs = data?.recommendations ?? []
  return (
    <section className="overflow-hidden rounded-lg border border-forest-200 bg-white shadow-[0_1px_2px_rgba(32,41,35,0.04),0_10px_28px_-16px_rgba(23,61,45,0.3)]" aria-label="Autopilot recommendations">
      <header className="flex items-center justify-between gap-3 bg-gradient-to-br from-forest to-forest-600 px-4 py-3 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 ring-1 ring-inset ring-white/25"><Sparkles className="h-4 w-4 text-harvest-200" aria-hidden /></span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-forest-200">KrishiFlow Autopilot</p>
            <h2 className="font-display text-base font-bold leading-tight text-white">{loading && !data ? 'Analysing the schedule...' : recs.length ? `${recs.length} recommendation${recs.length === 1 ? '' : 's'}` : 'All clear'}</h2>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="h-9 w-9 text-white hover:bg-white/15 hover:text-white" aria-label="Refresh recommendations" onClick={onReload}><RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} /></Button>
          <Button variant="ghost" size="icon" className="h-9 w-9 text-white hover:bg-white/15 hover:text-white" aria-label={open ? 'Collapse recommendations' : 'Expand recommendations'} aria-expanded={open} onClick={() => setOpen((o) => !o)}><ChevronDown className={cn('h-4 w-4 transition-transform', !open && '-rotate-90')} /></Button>
        </div>
      </header>
      {open && (
        error ? <p className="px-4 py-3 text-sm text-danger">{error}</p>
        : loading && !data ? <div className="space-y-2 p-4"><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
        : recs.length === 0 ? <p className="px-4 py-4 text-sm text-ink-muted">No pending requests, conflicts or risks right now. Recommendations are recomputed from live data every time you refresh.</p>
        : (
          <ul className="thin-scroll max-h-72 divide-y divide-stone-200 overflow-y-auto">
            {recs.map((r) => {
              const S = SEV[r.severity] ?? SEV.info
              const Icon = S.icon
              return (
                <li key={r.id} className="relative flex flex-col gap-2 px-4 py-3 pl-5 sm:flex-row sm:items-center sm:gap-4">
                  <span className={cn('absolute inset-y-3 left-0 w-[3px] rounded-r-full', S.bar)} aria-hidden />
                  <Icon className={cn('hidden h-5 w-5 shrink-0 sm:block', S.text)} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-ink">{r.title}</p>
                    <p className="text-xs leading-relaxed text-ink-soft">{r.detail}</p>
                  </div>
                  {r.action && <Button size="sm" variant={r.severity === 'info' ? 'primary' : 'secondary'} className="shrink-0 self-start sm:self-center" loading={busyId === r.id} onClick={() => onAction(r)}>{r.action.label}</Button>}
                </li>
              )
            })}
          </ul>
        )
      )}
      {open && data?.generated_at && <p className="num border-t border-stone-100 px-4 py-1.5 text-[11px] text-ink-faint">Computed {formatDateTime(data.generated_at)} from live data. Travel times are estimates.</p>}
    </section>
  )
}
