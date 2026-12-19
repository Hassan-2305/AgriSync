import { AlertTriangle, ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '../../utils/cn'
import { formatTime } from '../../utils/format'
import { isUnavailable, serviceColour } from './timelineUtils'

const STATUS_STYLE = {
  scheduled: 'bg-info-soft text-info ring-info-border',
  in_progress: 'bg-forest text-white ring-forest-700',
  completed: 'bg-leaf-100 text-forest-700 ring-leaf-300',
}

/** One reservation piece on the timeline. Clicking opens the booking drawer. */
export function ReservationBlock({ reservation: r, segment, onSelect }) {
  const conflict = r.equipment && isUnavailable(r.equipment_status)
  const title = `${r.booking_reference} - ${r.farmer_name} (${r.village_name}) - ${r.service_name} - ${formatTime(r.start)} to ${formatTime(r.end)}${conflict ? ' - CONFLICT: this machine is not available' : ''}`
  return (
    <button
      type="button" title={title} aria-label={title} onClick={() => onSelect(r)}
      className={cn(
        'absolute inset-y-1.5 flex min-w-[8px] items-center gap-1 overflow-hidden text-left text-[11px] font-semibold leading-tight ring-1 ring-inset transition-shadow hover:shadow-md focus-visible:z-[3]',
        conflict ? 'bg-danger-soft text-danger ring-2 ring-danger' : STATUS_STYLE[r.booking_status] ?? 'bg-stone-100 text-ink ring-stone-300',
        segment.cutStart ? 'rounded-l-none' : 'rounded-l', segment.cutEnd ? 'rounded-r-none' : 'rounded-r',
      )}
      style={{ left: `${segment.left}%`, width: `${segment.width}%`, borderLeft: `4px solid ${serviceColour(r.service_name)}` }}
    >
      {segment.cutStart && <ChevronLeft className="h-3 w-3 shrink-0" aria-hidden />}
      {conflict && <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />}
      <span className="min-w-0 flex-1 truncate pl-0.5"><span className="num">{r.booking_reference}</span> <span className="font-medium opacity-80">{r.farmer_name}</span></span>
      {segment.cutEnd && <ChevronRight className="h-3 w-3 shrink-0" aria-hidden />}
    </button>
  )
}
