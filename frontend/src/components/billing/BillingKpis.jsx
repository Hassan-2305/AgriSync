import { formatINR } from '../../utils/format'
import { Skeleton } from '../ui'
import { cn } from '../../utils/cn'

function Tile({ label, caption, value, loading, accent, valueClass }) {
  return (
    <div className="relative overflow-hidden rounded-md border border-stone-200 bg-white p-4 pl-5">
      <span className={cn('absolute inset-y-0 left-0 w-1.5', accent)} aria-hidden />
      <p className="micro-label">{label}</p>
      {loading ? <Skeleton className="mt-2 h-9 w-32" /> : <p className={cn('font-kpi mt-1 text-3xl leading-none', valueClass)}>{formatINR(value)}</p>}
      <p className="mt-2 text-xs text-ink-muted">{caption}</p>
    </div>
  )
}

/** Invoiced (billed, not yet cash) vs collected (cash in hand) vs outstanding (still owed), plus a collection bar. */
export function BillingKpis({ summary, loading }) {
  const invoiced = summary?.invoiced ?? 0
  const collected = summary?.collected ?? 0
  const rate = invoiced > 0 ? Math.round((collected / invoiced) * 100) : 0
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Tile label="Total invoiced" caption="Billed for completed jobs" value={invoiced} loading={loading} accent="bg-forest" />
        <Tile label="Collected" caption="Cash and UPI received" value={collected} loading={loading} accent="bg-leaf" valueClass="text-success" />
        <Tile label="Outstanding" caption="Still to be collected" value={summary?.outstanding ?? 0} loading={loading} accent="bg-harvest" valueClass={summary?.outstanding > 0 ? 'text-danger' : undefined} />
      </div>
      {!loading && summary && (
        <div className="flex items-center gap-3 text-xs text-ink-muted">
          <span className="shrink-0">Collected so far</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-harvest-100" role="progressbar" aria-label="Share of invoiced amount collected" aria-valuemin={0} aria-valuemax={100} aria-valuenow={rate}>
            <div className="h-full rounded-full bg-leaf" style={{ width: `${rate}%` }} />
          </div>
          <span className="num shrink-0 font-semibold text-ink">{rate}%</span>
        </div>
      )}
    </div>
  )
}
