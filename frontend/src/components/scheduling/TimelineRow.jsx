import { useRef, useState } from 'react'
import { Plane, Wrench } from 'lucide-react'
import { ReservationBlock } from './ReservationBlock'
import { DAY_HOURS, DAY_START, bookedHours, drag, isUnavailable, istIso, leaveSpan, segmentsFor } from './timelineUtils'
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
const TRAVEL = { backgroundImage: 'repeating-linear-gradient(135deg, rgba(214,163,84,0.55) 0 4px, rgba(251,245,234,0.95) 4px 8px)' }
const LEAVE = { backgroundImage: 'repeating-linear-gradient(135deg, rgba(123,94,167,0.22) 0 6px, rgba(240,235,247,0.95) 6px 12px)' }

const DOT = { available: 'bg-leaf', in_use: 'bg-forest', maintenance: 'bg-harvest', out_of_service: 'bg-danger' }

/**
 * One resource (machine or operator): sticky label on the left, then the track with reservations, estimated travel
 * buffers and (for operators) leave. The track is also the drop target when a manager drags a job here.
 */
export function TimelineRow({ id, title, subtitle, status, kind = 'equipment', resourceId, reservations, travel = [], leaves = [], days, onSelect, canMove, onDropMove, conflictFor, isDim }) {
  const down = isUnavailable(status)
  const hours = bookedHours(reservations, days)
  const track = useRef(null)
  const [ghost, setGhost] = useState(null)
  const total = DAY_HOURS * days.length

  // Where would the dragged block land if dropped at this pointer position? (snaps to 30 minutes, stays inside a day)
  const landing = (e) => {
    const d = drag.current
    if (!d || !track.current) return null
    const r = d.reservation
    if ((r.resource_type === 'operator') !== (kind === 'operator')) return null
    const rect = track.current.getBoundingClientRect()
    const dur = (new Date(r.end) - new Date(r.start)) / 3600000
    let h = Math.round(((e.clientX - rect.left - d.grabPx) / rect.width) * total * 2) / 2
    h = Math.max(0, Math.min(total - dur, h))
    const dayIdx = Math.min(days.length - 1, Math.floor((h + 0.01) / DAY_HOURS))
    const within = Math.max(0, Math.min(DAY_HOURS - dur, h - dayIdx * DAY_HOURS))
    return { start: istIso(days[dayIdx], DAY_START + within), left: ((dayIdx * DAY_HOURS + within) / total) * 100, width: (dur / total) * 100 }
  }

  const dropProps = canMove ? {
    onDragOver: (e) => { const l = landing(e); if (l) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setGhost(l) } },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setGhost(null) },
    onDrop: (e) => { e.preventDefault(); const l = landing(e); setGhost(null); if (l) onDropMove({ reservation: drag.current.reservation, start: l.start, target: { type: kind, id: resourceId } }); drag.current = null },
  } : {}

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
      <div ref={track} {...dropProps} className={cn('relative h-[52px] min-w-[var(--track)] flex-1 transition-colors group-hover/row:bg-[#FBFAF6]/60', ghost && 'bg-harvest-50')} style={down ? HATCH : gridStyle(days.length)}>
        {down && (
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center">
            <span className="flex items-center gap-1.5 rounded-full border border-warning-border bg-warning-soft px-2.5 py-0.5 text-[11px] font-semibold text-warning shadow-sm"><Wrench className="h-3 w-3" aria-hidden />{EQUIPMENT_STATUS[status].label} - not available</span>
          </span>
        )}
        {leaves.flatMap((lv) => segmentsFor(leaveSpan(lv), days).map((seg, i) => (
          <span key={`l${lv.id}-${i}`} className="absolute inset-y-0 z-[1] flex items-center overflow-hidden border-x border-[#C9BBDD]" style={{ left: `${seg.left}%`, width: `${seg.width}%`, ...LEAVE }} title={`${lv.operator_name} on leave ${lv.start_date} to ${lv.end_date}${lv.reason ? ` (${lv.reason})` : ''}`}>
            <span className="ml-1.5 flex items-center gap-1 whitespace-nowrap rounded-full bg-white/85 px-2 py-0.5 text-[10px] font-bold text-[#5B4380] shadow-sm"><Plane className="h-3 w-3" aria-hidden />On leave{lv.reason ? ` - ${lv.reason}` : ''}</span>
          </span>
        )))}
        {travel.flatMap((t, n) => segmentsFor(t, days).map((seg, i) => (
          <span key={`t${n}-${i}`} className="pointer-events-none absolute inset-y-[17px] z-[1] rounded-sm ring-1 ring-inset ring-harvest-300" style={{ left: `${seg.left}%`, width: `${seg.width}%`, ...TRAVEL }}
            title={`Estimated travel ${t.minutes} min (${t.km} km straight line) from ${t.origin === 'depot' ? 'the depot' : t.origin}. Estimate, not road routing.`} />
        )))}
        {reservations.flatMap((r) => segmentsFor(r, days).map((seg, i) => (
          <ReservationBlock key={`${r.id}-${i}`} reservation={r} segment={seg} dayCount={days.length} onSelect={onSelect} movable={canMove}
            conflict={conflictFor?.(r)} dim={isDim?.(r)} />
        )))}
        {ghost && <span className="pointer-events-none absolute inset-y-[5px] z-[6] rounded-md border-2 border-dashed border-harvest-500 bg-harvest/25" style={{ left: `${ghost.left}%`, width: `${ghost.width}%` }} aria-hidden />}
      </div>
    </div>
  )
}
