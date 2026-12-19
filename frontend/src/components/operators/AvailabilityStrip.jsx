import { formatClock, formatTime, todayISO } from '../../utils/format'

const DAY_START = 6
const DAY_END = 18
const HOURS = [6, 9, 12, 15, 18]
const pct = (hour) => ((Math.min(DAY_END, Math.max(DAY_START, hour)) - DAY_START) / (DAY_END - DAY_START)) * 100

const clockToHour = (clock) => { const [h, m] = String(clock).split(':'); return Number(h) + Number(m) / 60 }

/**
 * Today's day (06:00-18:00): the shift window is shaded, booked jobs are amber blocks.
 * Reservations are positioned from their real start/end timestamps relative to today's midnight (IST).
 */
export function AvailabilityStrip({ operator }) {
  const midnight = new Date(`${todayISO()}T00:00:00+05:30`).getTime()
  const hourOf = (iso) => (new Date(iso).getTime() - midnight) / 3_600_000
  const jobs = operator.upcoming_reservations
    .map((r) => ({ ...r, from: hourOf(r.start), to: hourOf(r.end) }))
    .filter((r) => r.to > DAY_START && r.from < DAY_END)

  const shiftFrom = clockToHour(operator.shift_start)
  const shiftTo = clockToHour(operator.shift_end)

  return (
    <div>
      <div className="relative h-9 overflow-hidden rounded border border-stone-300 bg-stone-100" role="img"
        aria-label={`Today: shift ${formatClock(operator.shift_start)} to ${formatClock(operator.shift_end)}, ${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'} booked`}>
        <div className="absolute inset-y-0 bg-leaf-100" style={{ left: `${pct(shiftFrom)}%`, width: `${pct(shiftTo) - pct(shiftFrom)}%` }} />
        {HOURS.slice(1, -1).map((h) => <span key={h} className="absolute inset-y-0 w-px bg-stone-300" style={{ left: `${pct(h)}%` }} aria-hidden />)}
        {jobs.map((r) => (
          <div key={r.id} title={`${r.booking_reference} - ${r.service_name}, ${formatTime(r.start)} to ${formatTime(r.end)}`}
            className="absolute inset-y-1 overflow-hidden rounded-sm bg-harvest px-1 text-[10px] font-semibold leading-7 text-ink"
            style={{ left: `${pct(r.from)}%`, width: `${Math.max(1.5, pct(r.to) - pct(r.from))}%` }}>
            <span className="num">{r.booking_reference}</span>
          </div>
        ))}
      </div>
      <div className="num relative mt-1 h-4 text-[10px] text-ink-muted" aria-hidden>
        {HOURS.map((h) => <span key={h} className="absolute -translate-x-1/2 first:translate-x-0 last:-translate-x-full" style={{ left: `${pct(h)}%` }}>{String(h).padStart(2, '0')}:00</span>)}
      </div>
      <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-leaf-100 ring-1 ring-leaf-300" />Shift {formatClock(operator.shift_start)} - {formatClock(operator.shift_end)}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-harvest" />Booked</span>
        {jobs.length === 0 && <span>Free all day</span>}
      </p>
    </div>
  )
}
