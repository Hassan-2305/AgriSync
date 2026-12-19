import { Phone, IndianRupee } from 'lucide-react'
import { Button } from '../ui'
import { SkillBadges } from './SkillBadges'
import { AvailabilityStrip } from './AvailabilityStrip'
import { workload, workloadLabel } from './operatorUtils'
import { formatClock, formatINR, initials } from '../../utils/format'
import { cn } from '../../utils/cn'

/** The jobs list from the API is capped at 10, so show "10+" when it is full. */
export const jobCount = (operator) => {
  const n = operator.upcoming_reservations.length
  return n >= 10 ? '10+' : String(n)
}

export function WorkloadMeter({ operator }) {
  const w = workload(operator)
  const ratio = Math.min(1, w.ratio)
  const tone = w.ratio >= 0.85 ? 'bg-danger' : w.ratio >= 0.5 ? 'bg-harvest-400' : 'bg-leaf-400'
  return (
    <div>
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-semibold text-ink-soft">{workloadLabel(w.ratio)}</span>
        <span className="num text-ink-muted">{w.booked.toFixed(1).replace(/\.0$/, '')} of {w.shift.toFixed(0)} h booked today</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-stone-200" role="progressbar" aria-label="Today's workload" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}>
        <div className={cn('h-full rounded-full transition-[width] duration-200', tone)} style={{ width: `${ratio * 100}%` }} />
      </div>
    </div>
  )
}

export function OperatorCard({ operator: o, isManager, onView, onEdit }) {
  const busyNow = workload(o).jobs.length > 0
  return (
    <article className={cn('group relative flex flex-col rounded-md border bg-white p-4 transition duration-150 hover:-translate-y-0.5 hover:border-stone-400 hover:shadow-md motion-reduce:hover:translate-y-0', o.is_active ? 'border-stone-200' : 'border-stone-200 bg-stone-50')}>
      <div className="flex items-start gap-3">
        <span className="relative shrink-0">
          <span className={cn('flex h-12 w-12 items-center justify-center rounded-full font-display text-sm font-extrabold', o.is_active ? 'bg-forest text-white' : 'bg-stone-200 text-ink-muted')} aria-hidden>{initials(o.name)}</span>
          <span className={cn('absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white', !o.is_active ? 'bg-stone-400' : busyNow ? 'bg-harvest-400' : 'bg-leaf-400')} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <button type="button" onClick={() => onView(o)} className="block max-w-full text-left after:absolute after:inset-0 after:content-['']">
            <span className="block truncate font-display text-base font-bold">{o.name}</span>
          </button>
          <p className="num mt-0.5 flex items-center gap-1.5 text-xs text-ink-muted"><Phone className="h-3 w-3" aria-hidden />{o.phone || 'No phone'}</p>
          <p className={cn('mt-1 text-xs font-semibold', !o.is_active ? 'text-ink-muted' : busyNow ? 'text-warning' : 'text-success')}>{!o.is_active ? 'Inactive' : busyNow ? 'Booked today' : 'Free today'}</p>
        </div>
        <div className="text-right"><p className="font-kpi text-2xl leading-none">{jobCount(o)}</p><p className="micro-label mt-1">{o.upcoming_reservations.length === 1 ? 'job' : 'jobs'}</p></div>
      </div>

      <div className="mt-3"><SkillBadges skills={o.skills} /></div>

      <div className="mt-4 space-y-3 border-t border-stone-200 pt-3">
        <div>
          <p className="micro-label mb-1.5 flex justify-between"><span>Shift {formatClock(o.shift_start)} - {formatClock(o.shift_end)}</span><span className="num inline-flex items-center normal-case tracking-normal text-ink-soft"><IndianRupee className="h-3 w-3" aria-hidden />{o.wage_rate != null ? `${formatINR(o.wage_rate).replace('₹', '')}/h` : '-'}</span></p>
          <AvailabilityStrip operator={o} mini />
        </div>
        {o.is_active && <WorkloadMeter operator={o} />}
      </div>

      {isManager && (
        <div className="relative z-10 mt-3">
          <Button variant="secondary" size="sm" onClick={() => onEdit(o)} aria-label={`Edit ${o.name}`}>Edit</Button>
        </div>
      )}
    </article>
  )
}
