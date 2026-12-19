import { AlertTriangle, CheckCircle2, ChevronRight, Clock, MapPin } from 'lucide-react'
import { Badge } from '../ui'
import { formatDateTime, formatNumber } from '../../utils/format'
import { cn } from '../../utils/cn'
import { fmtQty } from './reviewMeta'

/** One finished job waiting for (or past) a billing decision. Whole card is the button that opens the drawer. */
export function ReviewJobCard({ execution: e, onOpen }) {
  const verified = e.status === 'verified'
  const diff = e.area_difference_pct
  return (
    <li>
      <button
        type="button" onClick={() => onOpen(e)}
        className="group flex w-full items-stretch gap-4 rounded-lg border border-stone-200 bg-white p-4 text-left transition-[border-color,box-shadow] duration-150 hover:border-stone-300 hover:shadow-md focus-visible:ring-2 focus-visible:ring-harvest"
      >
        <span className={cn('w-1 shrink-0 rounded-full', verified ? 'bg-success' : 'bg-harvest')} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-display text-base font-bold tracking-[-0.015em]">{e.farmer_name}</span>
            <span className="num text-xs font-semibold text-ink-muted">{e.reference}</span>
            {verified ? <Badge tone="success" dot>Verified</Badge> : <Badge tone="warning" dot>Needs your decision</Badge>}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
            <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden />{e.village}</span>
            <span>{e.service}</span>
            {e.equipment && <span>{e.equipment}</span>}
            {e.operator && <span>Operator {e.operator}</span>}
            {e.end_at && <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" aria-hidden />{formatDateTime(e.end_at)}</span>}
          </span>
          {!verified && e.review_reason && (
            <span className="mt-2.5 flex items-start gap-2 rounded-md bg-warning-soft px-2.5 py-2 text-xs text-warning">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /><span>{e.review_reason}</span>
            </span>
          )}
        </span>
        <span className="hidden shrink-0 flex-col items-end justify-center gap-0.5 text-right sm:flex">
          {e.billing_unit === 'acre' && e.reference_acres != null ? (
            <>
              <span className="micro-label">Recorded vs booked</span>
              <span className="num font-display text-lg font-extrabold tracking-tight">{formatNumber(e.actual_acres)} <span className="text-ink-faint">/</span> {formatNumber(e.reference_acres)}</span>
              {diff != null && <span className={cn('num text-xs font-semibold', Math.abs(diff) >= 20 ? 'text-danger' : 'text-ink-muted')}>{diff > 0 ? '+' : ''}{formatNumber(diff)}%</span>}
            </>
          ) : (
            <>
              <span className="micro-label">{verified ? 'Billed' : 'Recorded'}</span>
              <span className="num font-display text-lg font-extrabold tracking-tight">{fmtQty(verified ? e.authorised_quantity : (e.billing_unit === 'hour' ? e.billable_hours : e.booked_quantity), e.billing_unit)}</span>
            </>
          )}
        </span>
        {verified ? <CheckCircle2 className="h-5 w-5 shrink-0 self-center text-success" aria-hidden /> : <ChevronRight className="h-5 w-5 shrink-0 self-center text-ink-faint transition-transform group-hover:translate-x-0.5" aria-hidden />}
      </button>
    </li>
  )
}
