import { AlertTriangle, Check, ChevronLeft, ChevronRight, Flame } from 'lucide-react'
import { cn } from '../../utils/cn'
import { formatTime } from '../../utils/format'
import { drag, hourPx, isUnavailable, serviceColour } from './timelineUtils'

const DEPTH = 'shadow-[0_1px_0_rgba(32,41,35,0.05),0_1px_3px_rgba(23,61,45,0.18)] hover:shadow-[0_2px_0_rgba(32,41,35,0.04),0_6px_14px_rgba(23,61,45,0.24)]'

const STATUS_STYLE = {
  scheduled: 'bg-[#EAF3F5] text-[#134B59] ring-info-border',
  in_progress: 'bg-gradient-to-b from-forest-500 to-forest text-white ring-forest-800',
  completed: 'bg-leaf-100 text-forest-700 ring-leaf-300',
}
const CONFLICT_BG = { backgroundImage: 'repeating-linear-gradient(135deg, #F8E5E0 0 6px, #F1D2CB 6px 12px)' }

/**
 * One reservation piece on the timeline. Click opens the job drawer. Scheduled (not started) blocks can be
 * dragged by a manager to another time or another machine/operator; the drop is validated by the backend first.
 */
export function ReservationBlock({ reservation: r, segment, dayCount = 1, onSelect, movable = false, conflict: conflictReason, dim = false }) {
  const down = r.equipment && isUnavailable(r.equipment_status)
  const conflict = down || !!conflictReason
  const title = `${r.booking_reference} - ${r.farmer_name} (${r.village_name}) - ${r.service_name} - ${formatTime(r.start)} to ${formatTime(r.end)}${conflict ? ` - CONFLICT: ${conflictReason || 'this machine is not available'}` : ''}${movable ? ' - drag to move' : ''}`
  const px = segment.hours * hourPx(dayCount)
  const roomy = px >= 104
  const live = r.booking_status === 'in_progress'
  const done = r.booking_status === 'completed'
  const canDrag = movable && !segment.cutStart && !segment.cutEnd && r.booking_status === 'scheduled'
  return (
    <button
      type="button" title={title} aria-label={title} onClick={() => onSelect(r)}
      draggable={canDrag}
      onDragStart={canDrag ? (e) => {
        const rect = e.currentTarget.getBoundingClientRect()
        drag.current = { reservation: r, grabPx: e.clientX - rect.left }
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', String(r.id))
      } : undefined}
      onDragEnd={() => { drag.current = null }}
      className={cn(
        'absolute inset-y-[5px] flex min-w-[10px] items-stretch overflow-hidden text-left leading-tight ring-1 ring-inset transition-[transform,box-shadow,opacity] duration-150 hover:-translate-y-px focus-visible:z-[3] active:translate-y-0',
        DEPTH, canDrag && 'cursor-grab active:cursor-grabbing', dim && 'opacity-25',
        conflict ? 'text-danger ring-2 ring-danger' : STATUS_STYLE[r.booking_status] ?? 'bg-stone-100 text-ink ring-stone-300',
        segment.cutStart ? 'rounded-l-none' : 'rounded-l-md', segment.cutEnd ? 'rounded-r-none' : 'rounded-r-md',
      )}
      style={{ left: `${segment.left}%`, width: `${segment.width}%`, ...(conflict ? CONFLICT_BG : null) }}
    >
      <span className="w-1 shrink-0" style={{ background: serviceColour(r.service_name) }} aria-hidden />
      {segment.cutStart && <ChevronLeft className="my-auto ml-0.5 h-3 w-3 shrink-0 opacity-70" aria-hidden />}
      <span className="flex min-w-0 flex-1 flex-col justify-center px-1.5">
        <span className="flex min-w-0 items-center gap-1 text-[11px] font-semibold">
          {conflict && <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />}
          {!conflict && r.booking_urgency >= 1 && <Flame className={cn('h-3 w-3 shrink-0', r.booking_urgency >= 2 ? 'text-danger' : 'text-harvest-500')} aria-label="Urgent" />}
          {live && <span className="relative flex h-1.5 w-1.5 shrink-0" aria-hidden><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-harvest opacity-70" /><span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-harvest" /></span>}
          {done && <Check className="h-3 w-3 shrink-0" strokeWidth={3} aria-hidden />}
          <span className="num truncate font-mono tracking-tight">{r.booking_reference}</span>
          {px >= 84 && <span className="truncate font-medium opacity-85">{r.farmer_name}</span>}
        </span>
        {roomy && <span className="num mt-0.5 truncate text-[10px] opacity-75">{r.service_name} - {formatTime(r.start)} to {formatTime(r.end)}</span>}
      </span>
      {segment.cutEnd && <ChevronRight className="my-auto mr-0.5 h-3 w-3 shrink-0 opacity-70" aria-hidden />}
    </button>
  )
}
