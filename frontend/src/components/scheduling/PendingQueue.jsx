import { useState } from 'react'
import { toast } from 'sonner'
import { AlertCircle, CalendarClock, ChevronDown, Clock, Flame, Hourglass, Inbox, MapPin } from 'lucide-react'
import { Badge, Button, EmptyState, ErrorState, Skeleton } from '../ui'
import { PickTimeDialog } from './PickTimeDialog'
import { formatQuantity } from '../bookings/bookingUtils'
import { scheduleBooking } from '../../services/bookings'
import { errorMessage } from '../../utils/errors'
import { formatDate, formatNumber, formatRelative, todayISO } from '../../utils/format'
import { URGENCY, daysBetween } from './timelineUtils'
import { cn } from '../../utils/cn'

const pad = (n) => String(n).padStart(2, '0')

/** needed_by -> how urgent it is. Drives the left accent bar and the pill. */
function urgencyOf(neededBy) {
  if (!neededBy) return null
  const days = daysBetween(todayISO(), neededBy)
  if (days <= 1) return { tone: 'danger', bar: 'bg-danger', label: days < 0 ? 'Overdue' : days === 0 ? 'Needed today' : 'Needed tomorrow' }
  if (days <= 3) return { tone: 'warning', bar: 'bg-harvest', label: `Needed in ${days} days` }
  return { tone: 'neutral', bar: 'bg-transparent', label: `Needed by ${formatDate(neededBy)}` }
}

function QueueItem({ booking: b, position, last, canSchedule, busy, failure, onSchedule, onPick, onOpen }) {
  const urgency = urgencyOf(b.needed_by)
  const level = URGENCY[b.effective_urgency ?? 0]
  const waited = Date.now() - new Date(b.created_at).getTime() > 24 * 3600 * 1000
  return (
    <li className="group/item relative px-4 py-4 transition-colors hover:bg-[#FBFAF6]">
      {urgency && <span className={cn('absolute inset-y-3 left-0 w-[3px] rounded-r-full', urgency.bar)} aria-hidden />}
      <div className="flex gap-3">
        <div className="flex w-8 shrink-0 flex-col items-center" title={`Dispatch position ${position}${b.fair_position ? ` (arrival order ${b.fair_position})` : ''}`}>
          <span className="num font-display text-[1.6rem] font-extrabold leading-none tracking-tight text-harvest-500">{pad(position)}</span>
          {!last && <span className="mt-2 w-px flex-1 bg-gradient-to-b from-harvest-300 to-transparent" aria-hidden />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={() => onOpen(b)} className="num rounded bg-stone-100 px-1.5 py-0.5 font-mono text-xs font-bold tracking-tight text-forest-700 transition-colors hover:bg-forest-50 hover:underline">{b.reference}</button>
            <span className={cn('num shrink-0 text-[11px]', waited ? 'font-semibold text-warning' : 'text-ink-muted')}>queued {formatRelative(b.created_at)}</span>
          </div>
          <button type="button" onClick={() => onOpen(b)} className="mt-1.5 block max-w-full text-left">
            <p className="truncate font-display text-[15px] font-bold leading-snug text-ink">{b.farmer_name}</p>
            <p className="flex items-center gap-1 truncate text-xs text-ink-muted"><MapPin className="h-3 w-3 shrink-0" aria-hidden />{b.village_name}</p>
          </button>
          <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-soft">
            <span className="font-semibold">{b.service_name}</span>
            <span className="num rounded-full bg-forest-50 px-2 py-px text-xs font-semibold text-forest-700 ring-1 ring-inset ring-forest-200">{formatQuantity(b.quantity, b.billing_unit)}</span>
          </p>
          <p className="num mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
            <span className="flex items-center gap-1"><CalendarClock className="h-3 w-3" aria-hidden />wants {formatDate(b.requested_date)}</span>
            <span className="flex items-center gap-1"><Clock className="h-3 w-3" aria-hidden />{formatNumber(b.estimated_duration_hours)} h job</span>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {b.effective_urgency > 0 && <Badge tone={level.tone}><Flame className="h-3 w-3" aria-hidden />{level.label} urgency</Badge>}
            {urgency && <Badge tone={urgency.tone}><Hourglass className="h-3 w-3" aria-hidden />{urgency.label}</Badge>}
            {b.fair_position && b.fair_position !== position && <Badge tone="neutral">arrived #{b.fair_position}</Badge>}
          </div>
          {b.reason && <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">{b.reason}{b.urgency_reason && b.effective_urgency > 0 ? '' : ''}</p>}
          {failure && (
            <p role="alert" className="mt-2.5 flex items-start gap-2 rounded-md border border-warning-border bg-warning-soft px-2.5 py-2 text-xs leading-relaxed text-ink">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden /><span>{failure}</span>
            </p>
          )}
          {canSchedule && (
            <div className="mt-3 flex gap-2">
              <Button size="sm" loading={busy} onClick={() => onSchedule(b)}>Auto-allocate</Button>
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
export function PendingQueue({ bookings, loading, error, onRetry, isManager, expanded, onToggle, collapsible, date, onScheduled, onOpen, onExplain }) {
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
      if (res.explanation) onExplain?.({ booking: b, message: res.message, explanation: res.explanation })
    } catch (err) {
      setFailures((f) => ({ ...f, [b.id]: errorMessage(err) }))
      const ex = err?.response?.data?.error?.details?.explanation
      if (ex) onExplain?.({ booking: b, message: errorMessage(err), explanation: ex, failed: true })
    } finally { setBusyId(null) }
  }

  const count = bookings?.length ?? 0
  const toggle = collapsible && (
    <button type="button" onClick={onToggle} aria-expanded={expanded} aria-label={expanded ? 'Hide pending queue' : 'Show pending queue'}
      className="flex h-10 w-10 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-stone-100">
      <ChevronDown className={cn('h-4 w-4 transition-transform duration-150', !expanded && '-rotate-90')} />
    </button>
  )

  return (
    <section className="overflow-hidden rounded-lg border border-stone-200 bg-white shadow-[0_1px_2px_rgba(32,41,35,0.04),0_8px_24px_-14px_rgba(23,61,45,0.2)]">
      <header className="flex items-center justify-between gap-3 border-b border-stone-200 bg-gradient-to-br from-harvest-50 to-white px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="num flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-harvest font-display text-base font-extrabold text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.4)]" aria-hidden>{bookings ? count : '-'}</span>
          <div className="min-w-0">
            <p className="micro-label">Fair queue - urgency aware</p>
            <h2 className="font-display text-sm font-bold">Pending queue<span className="sr-only"> ({count})</span></h2>
          </div>
        </div>
        {toggle}
      </header>
      {expanded && (
        loading && !bookings ? <div className="space-y-3 p-4"><Skeleton className="h-28" /><Skeleton className="h-28" /></div>
          : error ? <ErrorState message={error} onRetry={onRetry} />
          : count === 0 ? <EmptyState icon={Inbox} title="Queue is clear" description="Every request has been scheduled. New bookings will appear here." />
          : (
            <ul className="thin-scroll divide-y divide-stone-200 xl:max-h-[calc(100dvh-15rem)] xl:overflow-y-auto">
              {bookings.map((b, i) => (
                <QueueItem key={b.id} booking={b} position={i + 1} last={i === count - 1} canSchedule={isManager} busy={busyId === b.id} failure={failures[b.id]}
                  onSchedule={schedule} onPick={setPickFor} onOpen={onOpen} />
              ))}
            </ul>
          )
      )}
      <PickTimeDialog booking={pickFor} defaultDate={date} onClose={() => setPickFor(null)}
        onFailed={(b, message) => setFailures((f) => ({ ...f, [b.id]: message }))}
        onScheduled={(b, booking) => { setFailures((f) => ({ ...f, [b.id]: null })); onScheduled(b, booking) }} />
    </section>
  )
}
