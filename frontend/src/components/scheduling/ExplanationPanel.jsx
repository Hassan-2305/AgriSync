import { AlertTriangle, ArrowDownUp, Ban, CheckCircle2, ChevronDown, Route } from 'lucide-react'
import { Badge } from '../ui'
import { URGENCY } from './timelineUtils'
import { cn } from '../../utils/cn'

const CODE_LABEL = {
  booked: 'Booked', maintenance: 'Maintenance', service_overdue: 'Service overdue', incompatible: 'Incompatible', no_skill: 'No skill',
  on_leave: 'On leave', off_shift: 'Off shift', inactive: 'Inactive', travel: 'Too far in time', weather: 'Weather', ranked_lower: 'Ranked lower',
}
const CODE_TONE = { ranked_lower: 'neutral', booked: 'warning', travel: 'warning', on_leave: 'info', maintenance: 'danger', service_overdue: 'danger', weather: 'info' }

/**
 * Renders the structured `explanation` the scheduling engine returns. Every line comes from the real decision data:
 * why the machines/operator were chosen, the fair-queue reason, an ESTIMATED travel time, warnings and why each
 * other candidate was excluded.
 */
export function ExplanationPanel({ explanation: x, compact = false }) {
  if (!x) return null
  const queue = x.queue
  const excluded = x.excluded ?? []
  const groups = excluded.reduce((acc, e) => { (acc[e.code] ??= []).push(e); return acc }, {})
  const urgency = queue && URGENCY[queue.effective_urgency]
  return (
    <div className="space-y-3 text-sm">
      {queue && (
        <div className="flex items-start gap-2 rounded-md border border-stone-200 bg-stone-50 px-3 py-2">
          <ArrowDownUp className="mt-0.5 h-4 w-4 shrink-0 text-forest-500" aria-hidden />
          <div className="min-w-0">
            <p className="micro-label">Fair queue</p>
            <p className="text-ink-soft"><span className="num font-semibold text-ink">Position {queue.position} of {queue.total}</span>
              {queue.position !== queue.fair_position && <span className="text-ink-muted"> (arrival order: {queue.fair_position})</span>}
              {urgency && queue.effective_urgency > 0 && <Badge tone={urgency.tone} className="ml-2">{urgency.label} urgency</Badge>}</p>
            <p className="text-xs text-ink-muted">{queue.reason}</p>
          </div>
        </div>
      )}
      {x.travel && x.travel.note && (
        <div className="flex items-start gap-2 rounded-md border border-harvest-200 bg-harvest-50 px-3 py-2">
          <Route className="mt-0.5 h-4 w-4 shrink-0 text-harvest-600" aria-hidden />
          <div className="min-w-0">
            <p className="micro-label">Estimated travel</p>
            <p className="num text-ink-soft"><span className="font-semibold text-ink">{x.travel.minutes ? `about ${x.travel.minutes} min` : 'none applied'}</span>{x.travel.km ? ` - ${x.travel.km} km straight line` : ''} <Badge tone="warning" className="ml-1">Estimate</Badge></p>
            <p className="text-xs text-ink-muted">{x.travel.note}</p>
          </div>
        </div>
      )}
      {x.reasons_selected?.length > 0 && (
        <div>
          <p className="micro-label mb-1.5">Why this was chosen</p>
          <ul className="space-y-1.5">
            {x.reasons_selected.map((r) => (
              <li key={r} className="flex items-start gap-2 text-ink-soft"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-leaf-500" aria-hidden />{r}</li>
            ))}
          </ul>
        </div>
      )}
      {x.earlier_slot_note && <p className="rounded-md border border-stone-200 bg-white px-3 py-2 text-xs text-ink-soft">{x.earlier_slot_note}</p>}
      {x.warnings?.length > 0 && (
        <ul className="space-y-1.5" aria-label="Warnings">
          {x.warnings.map((w) => (
            <li key={w} className="flex items-start gap-2 rounded-md border border-warning-border bg-warning-soft px-3 py-2 text-xs text-ink"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden />{w}</li>
          ))}
        </ul>
      )}
      {excluded.length > 0 && (
        <details className="group rounded-md border border-stone-200 bg-white" open={!compact && !x.reasons_selected?.length}>
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-ink-soft">
            <span className="flex items-center gap-2"><Ban className="h-3.5 w-3.5 text-ink-muted" aria-hidden />{excluded.length} other candidates were not used</span>
            <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="space-y-3 border-t border-stone-200 px-3 py-3">
            {Object.entries(groups).map(([code, list]) => (
              <div key={code}>
                <Badge tone={CODE_TONE[code] ?? 'neutral'}>{CODE_LABEL[code] ?? code} ({list.length})</Badge>
                <ul className={cn('mt-1.5 space-y-1 text-xs text-ink-muted')}>{list.map((e) => <li key={`${e.kind}${e.id}`}>{e.reason}</li>)}</ul>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  )
}
