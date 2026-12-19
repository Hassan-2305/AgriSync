import { Link } from 'react-router-dom'
import { Ban, CalendarClock, Check, ExternalLink, Flag, Inbox, MapPin, Phone, Play } from 'lucide-react'
import { Button, Drawer, ErrorState, Skeleton, StatusBadge } from '../ui'
import { ACTION_META } from './BookingActionMenu'
import { availableActions, formatQuantity } from './bookingUtils'
import { useAsync } from '../../hooks/useAsync'
import { useAuth } from '../../services/auth'
import { getBooking } from '../../services/bookings'
import { formatClock, formatDate, formatDateTime, formatINR, formatNumber, formatTime } from '../../utils/format'
import { cn } from '../../utils/cn'

const Row = ({ label, children }) => (
  <div className="min-w-0"><dt className="micro-label">{label}</dt><dd className="num mt-0.5 text-sm">{children}</dd></div>
)

/** requested -> scheduled -> started -> completed (or cancelled), a vertical rail with the current step highlighted. */
function Timeline({ b }) {
  const steps = [
    { label: 'Requested', at: b.requested_date, text: `${formatDate(b.requested_date)}${b.preferred_time ? `, ${formatClock(b.preferred_time)}` : ''}`, icon: Inbox },
    { label: 'Scheduled', at: b.scheduled_start, text: b.scheduled_start ? `${formatDateTime(b.scheduled_start)} to ${formatTime(b.scheduled_end)}` : 'Not scheduled yet', icon: CalendarClock },
    { label: 'Started', at: b.started_at, text: b.started_at ? formatDateTime(b.started_at) : 'Not started', icon: Play },
    { label: 'Completed', at: b.completed_at, text: b.completed_at ? formatDateTime(b.completed_at) : 'Not completed', icon: Flag },
  ]
  const lastDone = steps.reduce((acc, s, i) => (s.at ? i : acc), -1)
  return (
    <ol>
      {steps.map((s, i) => {
        const Icon = s.icon
        const done = !!s.at
        const current = i === lastDone && b.status !== 'completed' && b.status !== 'cancelled'
        return (
          <li key={s.label} className="relative flex gap-3 pb-5 last:pb-0">
            {i < steps.length - 1 && <span className={cn('absolute left-[13px] top-7 h-[calc(100%-1.75rem)] w-0.5 rounded', steps[i + 1].at ? 'bg-forest' : 'bg-stone-200')} aria-hidden />}
            <span className={cn('relative z-[1] flex h-7 w-7 shrink-0 items-center justify-center rounded-full ring-4 ring-white', done ? 'bg-forest text-white' : 'border-2 border-dashed border-stone-300 bg-white text-ink-faint', current && 'ring-harvest/40')}>
              {done && !current ? <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden /> : <Icon className="h-3.5 w-3.5" aria-hidden />}
            </span>
            <div className="min-w-0 pt-0.5"><p className={cn('text-sm font-bold', !done && 'font-semibold text-ink-faint')}>{s.label}{current && <span className="ml-2 rounded-full bg-harvest-100 px-2 py-px text-[10px] font-bold uppercase tracking-wide text-harvest-700">Current</span>}</p><p className={cn('num text-xs', done ? 'text-ink-soft' : 'text-ink-faint')}>{s.text}</p></div>
          </li>
        )
      })}
      {b.status === 'cancelled' && <li className="mt-3 flex items-center gap-2 rounded-md bg-stone-100 px-3 py-2 text-sm font-semibold text-ink-muted"><Ban className="h-4 w-4" aria-hidden />This booking was cancelled.</li>}
    </ol>
  )
}

const Section = ({ title, children }) => (
  <section className="border-b border-stone-200 bg-white p-5 last:border-b-0"><h3 className="micro-label mb-3 flex items-center gap-2 after:h-px after:flex-1 after:bg-stone-200">{title}</h3>{children}</section>
)

/** Right slide-over with everything about one booking, plus the same contextual actions as the list. */
export function BookingDrawer({ bookingId, onClose, refreshKey = 0, actions }) {
  const { isManager } = useAuth()
  const { data, loading, error, reload } = useAsync(() => getBooking(bookingId), [bookingId, refreshKey], { enabled: !!bookingId })
  const b = data?.id === bookingId ? data : null
  const keys = b ? availableActions(b, isManager) : []

  return (
    <Drawer open={!!bookingId} onOpenChange={(o) => !o && onClose()} title={b?.service_name ?? 'Booking'} description="Booking details">
      {loading && !b ? <div className="space-y-3 p-5"><Skeleton className="h-16" /><Skeleton className="h-40" /><Skeleton className="h-32" /></div>
        : error ? <ErrorState message={error} onRetry={reload} />
        : b && (
          <>
            <div className="space-y-4 border-b border-stone-200 bg-gradient-to-br from-forest-50 via-white to-white p-5">
              <div className="flex flex-wrap items-center gap-3">
                <span className="num rounded-md bg-forest px-2.5 py-1 font-mono text-base font-bold tracking-tight text-white shadow-sm">{b.reference}</span>
                <StatusBadge kind="booking" status={b.status} />
              </div>
              <div>
                <p className="font-display text-lg font-bold">{b.farmer_name}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-muted">
                  <span className="flex items-center gap-1.5"><Phone className="h-3.5 w-3.5" aria-hidden /><a className="num hover:underline" href={`tel:${b.farmer_phone}`}>{b.farmer_phone}</a></span>
                  <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" aria-hidden />{b.village_name}</span>
                </p>
              </div>
              {keys.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {keys.map((key) => {
                    const { label, icon: Icon, danger } = ACTION_META[key]
                    return <Button key={key} size="sm" variant={['schedule', 'start', 'complete'].includes(key) ? 'primary' : 'secondary'} className={cn(danger && 'text-danger')}
                      loading={actions.busyId === b.id && key === 'schedule'} icon={<Icon className="h-3.5 w-3.5" />} onClick={() => actions.run(key, b)}>{label}</Button>
                  })}
                </div>
              )}
            </div>

            <Section title="Job">
              <dl className="grid grid-cols-2 gap-4">
                <Row label="Service">{b.service_name}</Row>
                <Row label="Quantity">{formatQuantity(b.quantity, b.billing_unit)}</Row>
                <Row label="Agreed rate">{formatINR(b.agreed_rate)} / {b.billing_unit}</Row>
                <Row label="Estimated charges"><b className="font-kpi text-lg text-forest-700">{formatINR(b.estimated_amount)}</b></Row>
                <Row label="Estimated duration">{formatNumber(b.estimated_duration_hours)} hours</Row>
                {b.needed_by && <Row label="Needed by">{formatDate(b.needed_by)}</Row>}
              </dl>
            </Section>

            <Section title="Timeline"><Timeline b={b} /></Section>

            {b.allocations.length > 0 && (
              <Section title="Machines and operator">
                <ul className="space-y-2">
                  {b.allocations.map((a, i) => (
                    <li key={`${a.type}-${a.id}-${i}`} className="flex items-center justify-between gap-3 rounded border border-stone-200 px-3 py-2 text-sm">
                      <span className="min-w-0 truncate"><span className="micro-label mr-2">{a.type === 'equipment' ? 'Machine' : 'Operator'}</span>{a.label}</span>
                      <span className="num shrink-0 text-xs text-ink-muted">{formatTime(a.start)} - {formatTime(a.end)}</span>
                    </li>
                  ))}
                </ul>
              </Section>
            )}

            {b.status === 'completed' && (
              <Section title="Completion">
                <dl className="grid grid-cols-2 gap-4">
                  <Row label="Billable quantity">{formatQuantity(b.actual_quantity, b.billing_unit)}</Row>
                  <Row label="Actual time">{formatTime(b.actual_start)} - {formatTime(b.actual_end)}</Row>
                  {(b.meter_start !== null || b.meter_end !== null) && <Row label="Meter">{b.meter_start ?? '-'} to {b.meter_end ?? '-'} h</Row>}
                </dl>
                {b.completion_notes && <p className="mt-3 rounded bg-stone-100 px-3 py-2 text-sm text-ink-soft">{b.completion_notes}</p>}
                {b.invoice && (
                  <div className="mt-4 flex items-center justify-between gap-3 rounded border border-forest-200 bg-forest-50 px-4 py-3">
                    <div><p className="micro-label">Invoice</p><p className="num font-semibold">{b.invoice.reference}</p><p className="num text-xs text-ink-muted">{formatINR(b.invoice.amount_paid)} paid of {formatINR(b.invoice.total_amount)}</p></div>
                    <div className="flex flex-col items-end gap-1.5"><StatusBadge kind="invoice" status={b.invoice.status} />
                      {isManager && <Link to={`/billing?search=${b.invoice.reference}`} className="flex items-center gap-1 text-xs font-semibold text-forest-500 hover:underline">Open in Billing <ExternalLink className="h-3 w-3" aria-hidden /></Link>}
                    </div>
                  </div>
                )}
              </Section>
            )}

            {b.notes && <Section title="Notes"><p className="text-sm text-ink-soft">{b.notes}</p></Section>}
          </>
        )}
    </Drawer>
  )
}
