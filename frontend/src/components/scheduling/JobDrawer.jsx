import { CalendarClock, ExternalLink, Flame, Route, Truck, UserRound } from 'lucide-react'
import { Badge, Button, Drawer, StatusBadge } from '../ui'
import { URGENCY } from './timelineUtils'
import { formatDate, formatTime } from '../../utils/format'

/** Quick job card opened from a block on the board: who/what/when, estimated travel, and the move/open actions. */
export function JobDrawer({ job, onClose, onOpenBooking, onReschedule, isManager }) {
  const r = job?.reservation
  const sibs = job?.siblings ?? []
  const machines = sibs.filter((s) => s.equipment)
  const operator = sibs.find((s) => s.operator)
  const travel = job?.travel
  const urgency = URGENCY[r?.booking_urgency ?? 0]
  return (
    <Drawer open={!!job} onOpenChange={(o) => !o && onClose()} width="md" title={r ? `${r.booking_reference} - ${r.farmer_name}` : ''} description={r ? `${r.service_name}, ${r.village_name}` : ''}>
      {r && (
        <div className="space-y-5 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge kind="booking" status={r.booking_status} />
            {r.booking_urgency > 0 && <Badge tone={urgency.tone}><Flame className="h-3 w-3" aria-hidden />{urgency.label} urgency</Badge>}
          </div>
          <dl className="grid gap-4 rounded-lg border border-stone-200 bg-white p-4">
            <div><dt className="micro-label flex items-center gap-1.5"><CalendarClock className="h-3.5 w-3.5" aria-hidden />When</dt>
              <dd className="num mt-0.5 text-sm font-semibold">{formatDate(r.start)}, {formatTime(r.start)} to {formatTime(r.end)}</dd></div>
            <div><dt className="micro-label flex items-center gap-1.5"><Truck className="h-3.5 w-3.5" aria-hidden />Machines</dt>
              <dd className="mt-0.5 flex flex-wrap gap-1.5">{machines.map((m) => <span key={m.id} className="num rounded bg-stone-100 px-1.5 py-0.5 font-mono text-xs font-bold text-forest-700">{m.resource_label}</span>)}</dd></div>
            <div><dt className="micro-label flex items-center gap-1.5"><UserRound className="h-3.5 w-3.5" aria-hidden />Operator</dt>
              <dd className="mt-0.5 text-sm">{operator ? operator.resource_label : 'None needed for this service'}</dd></div>
            {travel && <div><dt className="micro-label flex items-center gap-1.5"><Route className="h-3.5 w-3.5" aria-hidden />Travel before this job</dt>
              <dd className="num mt-0.5 text-sm">about {travel.minutes} min ({travel.km} km straight line) from {travel.origin === 'depot' ? 'the depot' : travel.origin} <Badge tone="warning" className="ml-1">Estimate</Badge></dd></div>}
          </dl>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" icon={<ExternalLink className="h-4 w-4" />} onClick={() => onOpenBooking(r.booking)}>Open booking</Button>
            {isManager && r.booking_status === 'scheduled' && <Button onClick={() => onReschedule(job)}>Reschedule...</Button>}
          </div>
          {isManager && r.booking_status === 'scheduled' && <p className="text-xs text-ink-muted">Tip: you can also drag a scheduled block on the board to another time or another machine. The backend checks every move before it is saved.</p>}
        </div>
      )}
    </Drawer>
  )
}
