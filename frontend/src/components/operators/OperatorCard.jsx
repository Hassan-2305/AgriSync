import { Clock, IndianRupee, Phone } from 'lucide-react'
import { Badge, Button } from '../ui'
import { SkillBadges } from './SkillBadges'
import { formatClock, formatINR } from '../../utils/format'
import { cn } from '../../utils/cn'
import { initials } from '../../utils/format'

/** The jobs list from the API is capped at 10, so show "10+" when it is full. */
export const jobCount = (operator) => {
  const n = operator.upcoming_reservations.length
  return n >= 10 ? '10+' : String(n)
}

export function OperatorCard({ operator: o, isManager, onView, onEdit }) {
  return (
    <article className={cn('relative flex flex-col rounded-md border border-stone-200 bg-white p-4 transition-colors hover:border-stone-400', !o.is_active && 'bg-stone-50')}>
      <div className="flex items-start gap-3">
        <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-full font-display text-sm font-bold', o.is_active ? 'bg-forest text-white' : 'bg-stone-200 text-ink-muted')} aria-hidden>{initials(o.name)}</span>
        <div className="min-w-0 flex-1">
          <button type="button" onClick={() => onView(o)} className="block max-w-full text-left after:absolute after:inset-0 after:content-['']">
            <span className="block truncate font-display text-base font-bold">{o.name}</span>
          </button>
          <p className="num mt-0.5 flex items-center gap-1.5 text-xs text-ink-muted"><Phone className="h-3 w-3" aria-hidden />{o.phone || 'No phone'}</p>
        </div>
        <Badge tone={o.is_active ? 'success' : 'neutral'} dot>{o.is_active ? 'Active' : 'Inactive'}</Badge>
      </div>

      <div className="mt-4"><SkillBadges skills={o.skills} /></div>

      <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-stone-200 pt-3 text-xs">
        <div><dt className="micro-label flex items-center gap-1"><Clock className="h-3 w-3" aria-hidden />Shift</dt><dd className="num mt-0.5 font-semibold">{formatClock(o.shift_start)}-{formatClock(o.shift_end)}</dd></div>
        <div><dt className="micro-label flex items-center gap-1"><IndianRupee className="h-3 w-3" aria-hidden />Wage</dt><dd className="num mt-0.5 font-semibold">{o.wage_rate != null ? `${formatINR(o.wage_rate)}/h` : '-'}</dd></div>
        <div><dt className="micro-label">Upcoming</dt><dd className="num mt-0.5 font-semibold">{jobCount(o)} {o.upcoming_reservations.length === 1 ? 'job' : 'jobs'}</dd></div>
      </dl>

      {isManager && (
        <div className="relative z-10 mt-3">
          <Button variant="secondary" size="sm" onClick={() => onEdit(o)} aria-label={`Edit ${o.name}`}>Edit</Button>
        </div>
      )}
    </article>
  )
}
