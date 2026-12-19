import { CalendarCheck, CheckCircle2, CircleAlert, Sparkles, X } from 'lucide-react'
import { Button } from '../ui'
import { istDateKey } from './timelineUtils'
import { formatDate, formatTime } from '../../utils/format'

/** What the automatic allocation did: a summary bar, then one line per booking, scheduled or left pending with the reason. */
export function AllocationResult({ result, onDismiss, onShowDate }) {
  const total = result.results.length
  const share = total ? Math.round((result.scheduled / total) * 100) : 0
  return (
    <section className="animate-fade-in overflow-hidden rounded-lg border border-forest-200 bg-white shadow-[0_1px_2px_rgba(32,41,35,0.04),0_10px_28px_-14px_rgba(23,61,45,0.28)]" aria-label="Automatic allocation result">
      <header className="relative flex items-start justify-between gap-3 bg-gradient-to-br from-forest to-forest-600 px-4 py-3.5 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 ring-1 ring-inset ring-white/25"><Sparkles className="h-4 w-4 text-harvest-200" aria-hidden /></span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-forest-200">Automatic allocation</p>
            <h2 className="font-display text-base font-bold leading-tight text-white">Result</h2>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <div className="num hidden items-center gap-2 text-xs sm:flex">
            <span className="rounded-full bg-white/15 px-2.5 py-1 font-semibold ring-1 ring-inset ring-white/20">{result.scheduled} scheduled</span>
            <span className="rounded-full bg-harvest/90 px-2.5 py-1 font-semibold text-ink">{result.unscheduled} left pending</span>
          </div>
          <Button variant="ghost" size="icon" className="h-9 w-9 text-white hover:bg-white/15 hover:text-white active:bg-white/25" aria-label="Dismiss allocation result" onClick={onDismiss}><X className="h-4 w-4" /></Button>
        </div>
      </header>
      <div className="h-1 w-full bg-harvest-200" role="progressbar" aria-label="Share of requests scheduled" aria-valuemin={0} aria-valuemax={100} aria-valuenow={share}>
        <div className="h-full bg-leaf transition-[width] duration-200" style={{ width: `${share}%` }} />
      </div>
      <p className="num border-b border-stone-200 px-4 py-2 text-xs font-semibold text-ink-soft sm:hidden">{result.scheduled} scheduled, {result.unscheduled} left pending</p>
      {total === 0 ? (
        <p className="px-4 py-4 text-sm text-ink-muted">There were no pending bookings to allocate.</p>
      ) : (
        <ul className="thin-scroll max-h-72 divide-y divide-stone-200 overflow-y-auto">
          {result.results.map((r) => (
            <li key={r.booking} className="flex gap-3 px-4 py-3">
              {r.scheduled
                ? <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-success-soft text-success ring-1 ring-inset ring-success-border"><CheckCircle2 className="h-3.5 w-3.5" aria-label="Scheduled" /></span>
                : <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-warning-soft text-warning ring-1 ring-inset ring-warning-border"><CircleAlert className="h-3.5 w-3.5" aria-label="Left pending" /></span>}
              <div className="min-w-0 flex-1 text-sm">
                <p className="flex flex-wrap items-center gap-x-2 font-semibold"><span className="num rounded bg-stone-100 px-1.5 font-mono text-xs text-forest-700">{r.reference}</span>{r.farmer_name}</p>
                {r.scheduled ? (
                  <p className="num mt-0.5 text-xs text-ink-soft">
                    <span className="font-semibold text-ink">{formatDate(r.start)}, {formatTime(r.start)} to {formatTime(r.end)}</span>
                    {r.equipment?.length > 0 && <> - {r.equipment.join(', ')}</>}{r.operator && <> - {r.operator}</>}
                  </p>
                ) : <p className="mt-1 rounded border border-warning-border bg-warning-soft px-2 py-1 text-xs leading-relaxed text-ink">{r.message}</p>}
              </div>
              {r.scheduled && <Button variant="secondary" size="sm" className="shrink-0" icon={<CalendarCheck className="h-3.5 w-3.5" />} onClick={() => onShowDate(istDateKey(r.start))}>Show</Button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
