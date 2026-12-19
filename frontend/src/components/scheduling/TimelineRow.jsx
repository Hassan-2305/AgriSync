import { ReservationBlock } from './ReservationBlock'
import { DAY_HOURS, isUnavailable, segmentsFor } from './timelineUtils'
import { EQUIPMENT_STATUS } from '../../utils/constants'
import { cn } from '../../utils/cn'

/** Hour lines (strong) + half-hour lines (faint), drawn with CSS gradients so there is no DOM per gridline. */
export const gridStyle = (dayCount) => {
  const hours = DAY_HOURS * dayCount
  return {
    backgroundImage: `repeating-linear-gradient(to right, #D2CEBF 0 1px, transparent 1px calc(100% / ${hours})), repeating-linear-gradient(to right, #ECE9DE 0 1px, transparent 1px calc(100% / ${hours * 2}))`,
  }
}
const HATCH = { backgroundImage: 'repeating-linear-gradient(135deg, #E4E1D5 0 6px, #F6F5EF 6px 12px)' }

/** One resource (machine or operator): sticky label on the left, reservations laid over the track on the right. */
export function TimelineRow({ title, subtitle, status, reservations, days, onSelect }) {
  const down = isUnavailable(status)
  return (
    <div className="flex border-b border-stone-200/80 last:border-b-0">
      <div className={cn('sticky left-0 z-10 flex h-11 w-[var(--label)] shrink-0 flex-col justify-center border-r border-stone-200 bg-white px-3', down && 'bg-stone-100')}>
        <p className="truncate text-xs font-bold text-ink"><span className="num">{title}</span></p>
        <p className={cn('truncate text-[11px]', down ? 'font-semibold text-warning' : 'text-ink-muted')}>{down ? EQUIPMENT_STATUS[status].label : subtitle}</p>
      </div>
      <div className="relative h-11 min-w-[var(--track)] flex-1" style={down ? HATCH : gridStyle(days.length)}>
        {down && <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[11px] font-semibold uppercase tracking-wide text-ink-muted">{EQUIPMENT_STATUS[status].label} - not available</span>}
        {reservations.flatMap((r) => segmentsFor(r, days).map((seg, i) => (
          <ReservationBlock key={`${r.id}-${i}`} reservation={r} segment={seg} onSelect={onSelect} />
        )))}
      </div>
    </div>
  )
}
