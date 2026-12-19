import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, BellOff, ChevronRight } from 'lucide-react'
import { getActionSummary, listOpenActions } from '../../services/notifications'
import { useAsync } from '../../hooks/useAsync'
import { cn } from '../../utils/cn'
import { Skeleton } from '../ui'

const SEV = {
  critical: { label: 'Critical', dot: 'bg-danger', text: 'text-danger' },
  high: { label: 'High', dot: 'bg-harvest-600', text: 'text-harvest-700' },
  medium: { label: 'Medium', dot: 'bg-info', text: 'text-info' },
  low: { label: 'Low', dot: 'bg-stone-400', text: 'text-ink-muted' },
}
const ORDER = ['critical', 'high', 'medium', 'low']

/** Bell + panel fed by the Action Centre API. Polls the cheap summary every 90 s; loads the list only when opened. */
export function NotificationBell() {
  const [open, setOpen] = useState(false)
  const root = useRef(null)
  const summary = useAsync(getActionSummary)
  const list = useAsync(() => listOpenActions(6), [], { enabled: open })

  useEffect(() => {
    const t = setInterval(() => summary.reload({ silent: true }), 90000)
    return () => clearInterval(t)
  }, [summary.reload]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return undefined
    if (list.data) list.reload({ silent: true }) // first open is fetched by useAsync; later opens refresh quietly
    const onDown = (e) => { if (!root.current?.contains(e.target)) setOpen(false) }
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); root.current?.querySelector('button')?.focus() } }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const s = summary.data
  const available = s?.available !== false
  const count = available && s ? s.open ?? 0 : 0
  const urgent = available && s ? (s.by_severity?.critical ?? 0) + (s.by_severity?.high ?? 0) : 0
  const close = useCallback(() => setOpen(false), [])
  const label = !s ? 'Notifications' : !available ? 'Notifications (not available)' : `Notifications: ${count} open${urgent ? `, ${urgent} urgent` : ''}`

  return (
    <div ref={root} className="relative">
      <button
        type="button" onClick={() => setOpen((o) => !o)} aria-label={label} aria-haspopup="dialog" aria-expanded={open}
        className="relative flex h-10 w-10 items-center justify-center rounded-md text-ink-soft transition-colors duration-150 hover:bg-stone-200/70 hover:text-ink"
      >
        <Bell className="h-5 w-5" aria-hidden />
        {count > 0 && (
          <span className={cn('absolute right-1 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none text-white ring-2 ring-canvas num', urgent ? 'bg-danger' : 'bg-forest')} aria-hidden>
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog" aria-label="Notifications"
          className="fixed inset-x-3 top-[4.25rem] z-50 max-h-[calc(100dvh-5.5rem)] overflow-hidden rounded-xl border border-stone-200 bg-white shadow-xl animate-fade-in sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[24rem]"
        >
          <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
            <h2 className="font-display text-sm font-bold tracking-[-0.01em]">Needs attention</h2>
            {available && s && <span className="num text-xs text-ink-muted">{s.open} open</span>}
          </div>

          <div className="thin-scroll max-h-[min(26rem,calc(100dvh-12rem))] overflow-y-auto">
            {!s && summary.loading && <div className="space-y-2 p-4"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-10" /><Skeleton className="h-10" /></div>}
            {summary.error && <p role="alert" className="p-4 text-sm text-danger">Could not load notifications: {summary.error}</p>}
            {s && !available && (
              <div className="flex flex-col items-center gap-2 px-6 py-8 text-center">
                <BellOff className="h-8 w-8 text-ink-faint" aria-hidden />
                <p className="text-sm font-semibold">Notifications are not available</p>
                <p className="text-xs text-ink-muted">The Action centre service did not respond, so there is nothing to show yet.</p>
              </div>
            )}
            {s && available && (
              <>
                <div className="flex flex-wrap gap-1.5 border-b border-stone-100 px-4 py-2.5">
                  {ORDER.map((k) => (
                    <span key={k} className={cn('inline-flex items-center gap-1.5 rounded-full border border-stone-200 px-2 py-0.5 text-xs font-semibold', SEV[k].text)}>
                      <span className={cn('h-1.5 w-1.5 rounded-full', SEV[k].dot)} aria-hidden /><span className="num">{s.by_severity?.[k] ?? 0}</span> {SEV[k].label}
                    </span>
                  ))}
                </div>
                {list.loading && !list.data && <div className="space-y-2 p-4"><Skeleton className="h-12" /><Skeleton className="h-12" /></div>}
                {list.error && <p role="alert" className="p-4 text-sm text-danger">{list.error}</p>}
                {list.data?.available && list.data.results.length === 0 && (
                  <p className="px-6 py-8 text-center text-sm text-ink-muted">Nothing needs attention right now.</p>
                )}
                <ul>
                  {list.data?.available && list.data.results.map((a) => (
                    <li key={a.key} className="border-b border-stone-100 last:border-0">
                      <Link to={a.link || '/actions'} onClick={close} className="group flex gap-3 px-4 py-3 transition-colors hover:bg-stone-50">
                        <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', SEV[a.severity]?.dot ?? 'bg-stone-400')} aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold leading-snug">{a.title}</span>
                          {a.explanation && <span className="mt-0.5 line-clamp-2 block text-xs text-ink-muted">{a.explanation}</span>}
                          <span className={cn('mt-1 block text-[11px] font-semibold uppercase tracking-wide', SEV[a.severity]?.text)}>{SEV[a.severity]?.label ?? a.severity}</span>
                        </span>
                        <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-ink-faint transition-transform group-hover:translate-x-0.5" aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
          <div className="border-t border-stone-200 bg-stone-50/80 px-4 py-2.5">
            <Link to="/actions" onClick={close} className="flex h-9 items-center justify-between text-sm font-semibold text-forest hover:underline">
              Open Action centre <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}
