import { useState } from 'react'
import { toast } from 'sonner'
import { AlertCircle, CalendarClock, ChevronDown, Clock, Hourglass, Inbox } from 'lucide-react'
import { Badge, Button, EmptyState, ErrorState, Panel, Skeleton } from '../ui'
import { PickTimeDialog } from './PickTimeDialog'
import { formatQuantity } from '../bookings/bookingUtils'
import { scheduleBooking } from '../../services/bookings'
import { errorMessage } from '../../utils/errors'
import { formatDate, formatNumber, formatRelative } from '../../utils/format'
import { cn } from '../../utils/cn'

function QueueItem({ booking: b, position, canSchedule, busy, failure, onSchedule, onPick, onOpen }) {
  return (
    <li className="px-4 py-3">
      <div className="flex gap-3">
        <span className="num flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-harvest-100 text-xs font-bold text-harvest-700" title={`Position ${position} in the first-come-first-served queue`}>{position}</span>
        <div className="min-w-0 flex-1">
          <button type="button" onClick={() => onOpen(b)} className="block max-w-full text-left">
            <span className="num font-mono text-xs font-bold text-forest-700 hover:underline">{b.reference}</span>
            <p className="truncate text-sm font-semibold">{b.farmer_name} <span className="font-normal text-ink-muted">- {b.village_name}</span></p>
          </button>
          <p className="truncate text-sm text-ink-soft">{b.service_name} <span className="num text-ink-muted">- {formatQuantity(b.quantity, b.billing_unit)}</span></p>
          <p className="num mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
            <span className="flex items-center gap-1"><CalendarClock className="h-3 w-3" aria-hidden />{formatDate(b.requested_date)}</span>
            <span className="flex items-center gap-1"><Clock className="h-3 w-3" aria-hidden />{formatNumber(b.estimated_duration_hours)} h</span>
            <span>queued {formatRelative(b.created_at)}</span>
          </p>
          {b.needed_by && <Badge tone="warning" className="mt-1.5"><Hourglass className="h-3 w-3" aria-hidden />Needed by {formatDate(b.needed_by)}</Badge>}
          {failure && (
            <p role="alert" className="mt-2 flex items-start gap-2 rounded border border-warning-border bg-warning-soft px-2.5 py-2 text-xs text-ink">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden /><span>{failure}</span>
            </p>
          )}
          {canSchedule && (
            <div className="mt-2.5 flex gap-2">
              <Button size="sm" loading={busy} onClick={() => onSchedule(b)}>Schedule</Button>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => onPick(b)}>Pick time...</Button>
            </div>
          )}
        </div>
      </div>
    </li>
  )
}

/**
 * Pending requests in first-come-first-served order. "Schedule" asks the scheduler for the earliest slot;
 * "Pick time" lets the manager choose. A refusal is shown on the item itself and the booking stays pending.
 */
export function PendingQueue({ bookings, loading, error, onRetry, isManager, expanded, onToggle, collapsible, date, onScheduled, onOpen }) {
  const [busyId, setBusyId] = useState(null)
  const [failures, setFailures] = useState({})
  const [pickFor, setPickFor] = useState(null)

  const schedule = async (b) => {
    setBusyId(b.id)
    setFailures((f) => ({ ...f, [b.id]: null }))
    try {
      const res = await scheduleBooking(b.id)
      toast.success(res.message)
      onScheduled(b, res.booking)
    } catch (err) {
      setFailures((f) => ({ ...f, [b.id]: errorMessage(err) }))
    } finally { setBusyId(null) }
  }

  const count = bookings?.length ?? 0
  const toggle = collapsible && (
    <button type="button" onClick={onToggle} aria-expanded={expanded} aria-label={expanded ? 'Hide pending queue' : 'Show pending queue'}
      className="flex h-9 w-9 items-center justify-center rounded text-ink-muted hover:bg-stone-100">
      <ChevronDown className={cn('h-4 w-4 transition-transform', !expanded && '-rotate-90')} />
    </button>
  )

  return (
    <Panel flush title={`Pending queue${bookings ? ` (${count})` : ''}`} caption="First come, first served" action={toggle}>
      {expanded && (
        loading && !bookings ? <div className="space-y-3 p-4"><Skeleton className="h-20" /><Skeleton className="h-20" /></div>
          : error ? <ErrorState message={error} onRetry={onRetry} />
          : count === 0 ? <EmptyState icon={Inbox} title="Queue is clear" description="Every request has been scheduled. New bookings will appear here." />
          : (
            <ul className="thin-scroll divide-y divide-stone-200 xl:max-h-[calc(100dvh-14rem)] xl:overflow-y-auto">
              {bookings.map((b, i) => (
                <QueueItem key={b.id} booking={b} position={i + 1} canSchedule={isManager} busy={busyId === b.id} failure={failures[b.id]}
                  onSchedule={schedule} onPick={setPickFor} onOpen={onOpen} />
              ))}
            </ul>
          )
      )}
      <PickTimeDialog booking={pickFor} defaultDate={date} onClose={() => setPickFor(null)}
        onFailed={(b, message) => setFailures((f) => ({ ...f, [b.id]: message }))}
        onScheduled={(b, booking) => { setFailures((f) => ({ ...f, [b.id]: null })); onScheduled(b, booking) }} />
    </Panel>
  )
}
