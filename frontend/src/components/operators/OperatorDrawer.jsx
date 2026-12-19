import { Pencil, Phone } from 'lucide-react'
import { Badge, Button, Drawer, Furrow } from '../ui'
import { WorkloadMeter } from './OperatorCard'
import { AvailabilityStrip } from './AvailabilityStrip'
import { SkillBadges } from './SkillBadges'
import { formatClock, formatDate, formatINR, formatTime, initials } from '../../utils/format'

/** Detail drawer. `operator` comes from the loaded list so it refreshes after edits. */
export function OperatorDrawer({ operator: o, isManager, onClose, onEdit }) {
  return (
    <Drawer
      open={!!o} onOpenChange={(open) => !open && onClose()} title={o?.name ?? 'Operator'} description="Operator profile"
      actions={isManager && o && <Button variant="secondary" size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => onEdit(o)}>Edit</Button>}
    >
      {o && (
        <div className="space-y-px">
          <section className="border-b border-stone-200 bg-white">
            <div className="relative overflow-hidden bg-forest px-5 py-5 text-white">
              <Furrow className="text-leaf/30" lines={10} />
              <div className="relative flex items-center gap-4">
                <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-harvest font-display text-xl font-extrabold text-ink ring-2 ring-white/30" aria-hidden>{initials(o.name)}</span>
                <div className="min-w-0">
                  <p className="truncate font-display text-xl font-extrabold leading-tight text-white">{o.name}</p>
                  <p className="num mt-1 flex items-center gap-1.5 text-sm text-forest-100"><Phone className="h-3.5 w-3.5" aria-hidden />{o.phone || 'No phone'}</p>
                  <div className="mt-2"><Badge tone={o.is_active ? 'success' : 'neutral'} dot>{o.is_active ? 'Active' : 'Inactive'}</Badge></div>
                </div>
              </div>
            </div>
            <div className="space-y-5 p-5">
              <SkillBadges skills={o.skills} />
              <dl className="grid grid-cols-2 gap-3">
                <div className="rounded-md border border-stone-200 px-3 py-2.5"><dt className="micro-label">Shift</dt><dd className="num font-kpi mt-0.5 text-lg">{formatClock(o.shift_start)} - {formatClock(o.shift_end)}</dd></div>
                <div className="rounded-md border border-stone-200 px-3 py-2.5"><dt className="micro-label">Wage rate</dt><dd className="num font-kpi mt-0.5 text-lg">{o.wage_rate != null ? formatINR(o.wage_rate) : '-'}{o.wage_rate != null && <span className="ml-1 font-sans text-xs font-medium text-ink-muted">/ hour</span>}</dd></div>
              </dl>
              {o.is_active && <WorkloadMeter operator={o} />}
              {o.notes && <p className="rounded-md border-l-2 border-harvest bg-harvest-50 px-3 py-2 text-sm text-ink-soft">{o.notes}</p>}
            </div>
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
                  <li key={r.id} className="flex items-start justify-between gap-3 border-l-2 border-harvest px-5 py-3 transition-colors hover:bg-stone-50">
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
