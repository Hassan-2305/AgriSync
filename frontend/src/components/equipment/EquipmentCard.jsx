import { CalendarClock, Wrench } from 'lucide-react'
import { Badge } from '../ui'
import { ServiceMeter } from './ServiceMeter'
import { MachineMenu } from './MachineMenu'
import { displayStatus, serviceState } from './equipmentUtils'
import { formatDateTime } from '../../utils/format'
import { cn } from '../../utils/cn'

const STRIPE = { brand: 'bg-forest', success: 'bg-leaf', warning: 'bg-harvest', danger: 'bg-danger', neutral: 'bg-stone-400' }

/** Fleet card: status stripe on the left, code as the headline, service meter at the bottom. */
export function EquipmentCard({ equipment: e, isManager, onView, onEdit, onChangeStatus }) {
  const status = displayStatus(e)
  const serviceDue = serviceState(e)
  return (
    <article className="group relative flex overflow-hidden rounded-md border border-stone-200 bg-white transition-colors hover:border-stone-400">
      <span className={cn('w-1.5 shrink-0', STRIPE[status.tone])} aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <button type="button" onClick={() => onView(e)} className="min-w-0 text-left after:absolute after:inset-0 after:content-['']" aria-label={`Open ${e.code} ${e.name}`}>
            <p className="font-kpi text-xl leading-none">{e.code}</p>
            <p className="mt-1.5 truncate text-sm font-semibold text-ink-soft">{e.name}</p>
            <p className="truncate text-xs text-ink-muted">{e.category_label}{e.brand_model ? ` - ${e.brand_model}` : ''}</p>
          </button>
          <div className="relative z-10 -mr-2 -mt-1"><MachineMenu equipment={e} isManager={isManager} onView={onView} onEdit={onEdit} onChangeStatus={onChangeStatus} /></div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <Badge tone={status.tone} dot>{status.label}</Badge>
          {e.in_use_now && e.status !== 'available' && <Badge tone="warning">{e.status_label}</Badge>}
          {serviceDue === 'overdue' && <Badge tone="danger">Service overdue</Badge>}
          {serviceDue === 'soon' && <Badge tone="warning"><Wrench className="h-3 w-3" aria-hidden />Service soon</Badge>}
        </div>

        <div className="mt-4"><ServiceMeter equipment={e} /></div>

        <p className="mt-4 flex items-center gap-1.5 border-t border-stone-200 pt-3 text-xs text-ink-muted">
          <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {e.next_reservation_start ? <>Next job <b className="num font-semibold text-ink-soft">{formatDateTime(e.next_reservation_start)}</b></> : 'No upcoming reservations'}
        </p>
      </div>
    </article>
  )
}
