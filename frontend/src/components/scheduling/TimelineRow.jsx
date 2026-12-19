import { Wrench } from 'lucide-react'
import { ReservationBlock } from './ReservationBlock'
import { DAY_HOURS, bookedHours, isUnavailable, segmentsFor } from './timelineUtils'
import { EQUIPMENT_STATUS } from '../../utils/constants'
import { formatNumber, initials } from '../../utils/format'
import { cn } from '../../utils/cn'

/** Soft grid: alternate 1h bands, hour lines and faint half-hour lines. Pure CSS gradients, no DOM per gridline. */
export const gridStyle = (dayCount) => {
  const hours = DAY_HOURS * dayCount
  return {
    backgroundImage: [
      `repeating-linear-gradient(to right, transparent 0 calc(100% / ${hours}), rgba(23,61,45,0.022) calc(100% / ${hours}) calc(200% / ${hours}))`,
      `repeating-linear-gradient(to right, #E6E3D6 0 1px, transparent 1px calc(100% / ${hours}))`,
      `repeating-linear-gradient(to right, #F0EEE4 0 1px, transparent 1px calc(100% / ${hours * 2}))`,
    ].join(','),
  }
}
const HATCH = { backgroundImage: 'repeating-linear-gradient(135deg, rgba(171,166,149,0.34) 0 5px, rgba(246,245,239,0.9) 5px 11px)' }

const DOT = { available: 'bg-leaf', in_use: 'bg-forest', maintenance: 'bg-harvest', out_of_service: 'bg-danger' }

/** One resource (machine or operator): sticky label on the left, reservations laid over the track on the right. */
export function TimelineRow({ title, subtitle, status, kind, reservations, days, onSelect }) {
  const down = isUnavailable(status)
  const hours = bookedHours(reservations, days)
  return (
    <div className="group/row flex border-b border-stone-200/70 last:border-b-0">
      <div className={cn('sticky left-0 z-10 flex h-[52px] w-[var(--label)] shrink-0 items-center gap-2 border-r border-stone-200 bg-white px-2.5 transition-colors group-hover/row:bg-[#FBFAF6] sm:px-3', down && 'bg-stone-100 group-hover/row:bg-stone-100')}>
        {kind === 'operator'
          ? <span className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-full bg-forest-50 text-[10px] font-bold text-forest-700 ring-1 ring-inset ring-forest-200 sm:flex" aria-hidden>{initials(title)}</span>
          : <span className={cn('h-2 w-2 shrink-0 rounded-full ring-2 ring-white', DOT[status] ?? 'bg-stone-400')} aria-hidden title={EQUIPMENT_STATUS[status]?.label} />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-bold text-ink"><span className={cn('num', kind !== 'operator' && 'font-mono tracking-tight')}>{title}</span></p>
          <p className={cn('truncate text-[11px] leading-snug', down ? 'font-semibold text-warning' : 'text-ink-muted')}>{down ? EQUIPMENT_STATUS[status].label : subtitle}</p>
        </div>
        {hours > 0 && <span className="num hidden shrink-0 rounded bg-stone-100 px-1 text-[10px] font-semibold text-ink-soft sm:block" title="Booked hours in view">{formatNumber(hours)}h</span>}
      </div>
      <div className="relative h-[52px] min-w-[var(--track)] flex-1 transition-colors group-hover/row:bg-[#FBFAF6]/60" style={down ? HATCH : gridStyle(days.length)}>
        {down && (
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center">
            <span className="flex items-center gap-1.5 rounded-full border border-warning-border bg-warning-soft px-2.5 py-0.5 text-[11px] font-semibold text-warning shadow-sm"><Wrench className="h-3 w-3" aria-hidden />{EQUIPMENT_STATUS[status].label} - not available</span>
          </span>
        )}
        {reservations.flatMap((r) => segmentsFor(r, days).map((seg, i) => (
          <ReservationBlock key={`${r.id}-${i}`} reservation={r} segment={seg} dayCount={days.length} onSelect={onSelect} />
        )))}
      </div>
    </div>
  )
}
