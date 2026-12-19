import { formatClock, formatTime } from '../../utils/format'
import { clockToHour, pct, todayJobs } from './operatorUtils'
import { cn } from '../../utils/cn'

const HOURS = [6, 9, 12, 15, 18]

/**
 * Today's day (06:00-18:00): the shift window is shaded, booked jobs are amber blocks.
 * `mini` renders a thin bar (no labels) for cards.
 */
export function AvailabilityStrip({ operator, mini }) {
  const jobs = todayJobs(operator)
  const shiftFrom = clockToHour(operator.shift_start)
  const shiftTo = clockToHour(operator.shift_end)
  const label = `Today: shift ${formatClock(operator.shift_start)} to ${formatClock(operator.shift_end)}, ${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'} booked`

  return (
    <div>
      <div className={cn('relative overflow-hidden rounded border border-stone-300 bg-stone-100', mini ? 'h-3.5 rounded-full' : 'h-10')} role="img" aria-label={label}
        style={{ backgroundImage: 'repeating-linear-gradient(135deg, rgba(134,129,111,0.18) 0 4px, transparent 4px 8px)' }}>
        <div className="absolute inset-y-0 bg-leaf-100" style={{ left: `${pct(shiftFrom)}%`, width: `${Math.max(0, pct(shiftTo) - pct(shiftFrom))}%` }} />
        {!mini && HOURS.slice(1, -1).map((h) => <span key={h} className="absolute inset-y-0 w-px bg-stone-300" style={{ left: `${pct(h)}%` }} aria-hidden />)}
        {jobs.map((r) => (
          <div key={r.id} title={`${r.booking_reference} - ${r.service_name}, ${formatTime(r.start)} to ${formatTime(r.end)}`}
            className={cn('absolute overflow-hidden bg-harvest text-[10px] font-semibold text-ink', mini ? 'inset-y-0.5 rounded-full' : 'inset-y-1 rounded-sm px-1 leading-8 shadow-sm')}
            style={{ left: `${pct(r.from)}%`, width: `${Math.max(mini ? 2 : 1.5, pct(r.to) - pct(r.from))}%` }}>
            {!mini && <span className="num">{r.booking_reference}</span>}
          </div>
        ))}
      </div>
      <div className={cn('num relative text-[10px] text-ink-muted', mini ? 'mt-1 h-3.5' : 'mt-1 h-4')} aria-hidden>
        {(mini ? [6, 12, 18] : HOURS).map((h) => <span key={h} className="absolute -translate-x-1/2 first:translate-x-0 last:-translate-x-full" style={{ left: `${pct(h)}%` }}>{String(h).padStart(2, '0')}{mini ? '' : ':00'}</span>)}
      </div>
      {!mini && (
        <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-leaf-100 ring-1 ring-leaf-300" />Shift {formatClock(operator.shift_start)} - {formatClock(operator.shift_end)}</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-harvest" />Booked</span>
          {jobs.length === 0 && <span>Free all day</span>}
        </p>
      )}
    </div>
  )
}
