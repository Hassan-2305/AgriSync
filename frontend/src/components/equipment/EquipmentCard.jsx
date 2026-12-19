import { CalendarClock, Wrench } from 'lucide-react'
import { CategoryIcon } from './CategoryIcon'
import { ServiceGauge } from './ServiceGauge'
import { MachineMenu } from './MachineMenu'
import { HATCH, displayStatus, hasHours, isDown, serviceState } from './equipmentUtils'
import { formatDate, formatTime } from '../../utils/format'
import { cn } from '../../utils/cn'

const BAR = { brand: 'bg-forest', success: 'bg-leaf-400', warning: 'bg-harvest-400', danger: 'bg-danger', neutral: 'bg-stone-400' }
const RIBBON = {
  brand: 'bg-forest text-white', success: 'bg-leaf-100 text-leaf-600', warning: 'bg-harvest-100 text-harvest-700',
  danger: 'bg-danger-soft text-danger', neutral: 'bg-stone-200 text-ink-soft',
}

export function ReservationChips({ reservations, max = 2 }) {
  if (!reservations.length) return <span className="text-xs text-ink-muted">No upcoming reservations</span>
  const shown = reservations.slice(0, max)
  return (
    <ul className="flex flex-wrap items-center gap-1.5">
      {shown.map((r) => (
        <li key={r.id} title={`${r.booking_reference} - ${r.service_name}`} className="num inline-flex items-center gap-1 rounded-md bg-stone-100 px-2 py-1 text-[11px] font-semibold text-ink-soft ring-1 ring-inset ring-stone-200">
          <CalendarClock className="h-3 w-3 text-ink-faint" aria-hidden />{formatDate(r.start).replace(/ \d{4}$/, '')}, {formatTime(r.start)}
        </li>
      ))}
      {reservations.length > max && <li className="num text-[11px] font-semibold text-ink-muted">+{reservations.length - max} more</li>}
    </ul>
  )
}

/** Fleet card: status bar + ribbon, circular service gauge, reservation chips. Machines that cannot work are hatched and muted. */
export function EquipmentCard({ equipment: e, isManager, onView, onEdit, onChangeStatus }) {
  const status = displayStatus(e)
  const serviceDue = serviceState(e)
  const down = isDown(e)
  return (
    <article className={cn('group relative flex flex-col overflow-hidden rounded-md border bg-white transition duration-150 hover:-translate-y-0.5 hover:border-stone-400 hover:shadow-md motion-reduce:hover:translate-y-0', down ? 'border-stone-300 bg-stone-50' : 'border-stone-200')}
      style={down ? { backgroundImage: HATCH } : undefined}>
      <span className={cn('h-1 w-full', BAR[status.tone])} aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide', RIBBON[status.tone])}>
            {e.in_use_now && <span className="relative flex h-1.5 w-1.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white/70 motion-reduce:hidden" /><span className="relative h-1.5 w-1.5 rounded-full bg-white" /></span>}
            {status.label}
          </span>
          <div className="relative z-10 -mr-2 -mt-1.5"><MachineMenu equipment={e} isManager={isManager} onView={onView} onEdit={onEdit} onChangeStatus={onChangeStatus} /></div>
        </div>

        <div className="mt-2 flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <button type="button" onClick={() => onView(e)} className="block max-w-full text-left after:absolute after:inset-0 after:content-['']" aria-label={`Open ${e.code} ${e.name}`}>
              <span className="flex items-center gap-1.5 font-kpi text-2xl leading-none"><CategoryIcon category={e.category} className="h-5 w-5 text-forest-400" />{e.code}</span>
              <span className={cn('mt-2 block truncate text-sm font-semibold', down ? 'text-ink-muted' : 'text-ink-soft')}>{e.name}</span>
            </button>
            <p className="truncate text-xs text-ink-muted">{e.category_label}{e.brand_model ? ` - ${e.brand_model}` : ''}</p>
            {(serviceDue === 'overdue' || serviceDue === 'soon') && (
              <p className={cn('mt-2 inline-flex items-center gap-1 text-xs font-semibold', serviceDue === 'overdue' ? 'text-danger' : 'text-warning')}><Wrench className="h-3 w-3" aria-hidden />{serviceDue === 'overdue' ? 'Service overdue' : 'Service soon'}</p>
            )}
            {down && <p className="mt-2 text-xs font-semibold text-ink-muted">{e.status === 'maintenance' ? 'In the workshop' : 'Not available for jobs'}</p>}
          </div>
          {hasHours(e) ? <ServiceGauge equipment={e} dim={down} /> : <span className="flex h-[76px] w-[76px] shrink-0 items-center justify-center rounded-full border border-dashed border-stone-300 text-center text-[10px] font-semibold leading-tight text-ink-faint">No hour<br />meter</span>}
        </div>

        <div className="mt-4 border-t border-stone-200 pt-3">
          <p className="micro-label mb-1.5">Next up</p>
          <ReservationChips reservations={e.upcoming_reservations} />
        </div>
      </div>
    </article>
  )
}
