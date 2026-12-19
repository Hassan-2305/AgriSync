import { Pencil, Phone } from 'lucide-react'
import { Badge, Button, Drawer } from '../ui'
import { AvailabilityStrip } from './AvailabilityStrip'
import { SkillBadges } from './SkillBadges'
import { formatClock, formatDate, formatINR, formatTime } from '../../utils/format'

/** Detail drawer. `operator` comes from the loaded list so it refreshes after edits. */
export function OperatorDrawer({ operator: o, isManager, onClose, onEdit }) {
  return (
    <Drawer
      open={!!o} onOpenChange={(open) => !open && onClose()} title={o?.name ?? 'Operator'} description="Operator profile"
      actions={isManager && o && <Button variant="secondary" size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => onEdit(o)}>Edit</Button>}
    >
      {o && (
        <div className="space-y-px">
          <section className="space-y-5 border-b border-stone-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge tone={o.is_active ? 'success' : 'neutral'} dot>{o.is_active ? 'Active' : 'Inactive'}</Badge>
              <p className="num flex items-center gap-1.5 text-sm text-ink-soft"><Phone className="h-3.5 w-3.5 text-ink-faint" aria-hidden />{o.phone || 'No phone'}</p>
            </div>
            <SkillBadges skills={o.skills} />
            <dl className="grid grid-cols-2 gap-4">
              <div><dt className="micro-label">Shift</dt><dd className="num mt-0.5 text-sm">{formatClock(o.shift_start)} - {formatClock(o.shift_end)}</dd></div>
              <div><dt className="micro-label">Wage rate</dt><dd className="num mt-0.5 text-sm">{o.wage_rate != null ? `${formatINR(o.wage_rate)} / hour` : '-'}</dd></div>
            </dl>
            {o.notes && <p className="rounded bg-stone-100 px-3 py-2 text-sm text-ink-soft">{o.notes}</p>}
          </section>

          <section className="border-b border-stone-200 bg-white p-5">
            <h3 className="micro-label mb-3">Availability today</h3>
            <AvailabilityStrip operator={o} />
          </section>

          <section className="bg-white">
            <h3 className="micro-label px-5 pt-5">Upcoming assignments ({o.upcoming_reservations.length})</h3>
            {o.upcoming_reservations.length === 0 ? <p className="px-5 pb-5 pt-2 text-sm text-ink-muted">No jobs assigned right now.</p> : (
              <ul className="mt-2 divide-y divide-stone-200">
                {o.upcoming_reservations.map((r) => (
                  <li key={r.id} className="flex items-start justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold"><span className="num">{r.booking_reference}</span> <span className="font-normal text-ink-muted">- {r.service_name}</span></p>
                      <p className="truncate text-xs text-ink-muted">{r.farmer_name}</p>
                    </div>
                    <p className="num shrink-0 text-right text-xs text-ink-soft">{formatDate(r.start)}<br />{formatTime(r.start)} - {formatTime(r.end)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Drawer>
  )
}
