import { formatINR } from '../../utils/format'
import { Skeleton } from '../ui'
import { cn } from '../../utils/cn'

function Tile({ label, caption, value, loading, dot, valueClass, className }) {
  return (
    <div className={cn('min-w-0 p-5', className)}>
      <p className="micro-label flex items-center gap-2"><span className={cn('h-2.5 w-2.5 rounded-full', dot)} aria-hidden />{label}</p>
      {loading ? <Skeleton className="mt-3 h-10 w-36" /> : <p className={cn('font-kpi mt-2 text-[2rem] leading-none sm:text-4xl', valueClass)}>{formatINR(value)}</p>}
      <p className="mt-2 text-xs text-ink-muted">{caption}</p>
    </div>
  )
}

/** Invoiced vs collected vs outstanding, with one proportional bar showing how the invoiced total splits. */
export function BillingKpis({ summary, loading }) {
  const invoiced = Number(summary?.invoiced ?? 0)
  const collected = Number(summary?.collected ?? 0)
  const outstanding = Number(summary?.outstanding ?? 0)
  const rate = invoiced > 0 ? Math.round((collected / invoiced) * 100) : 0
  return (
    <div className="overflow-hidden rounded-lg border border-stone-200 bg-white shadow-[0_1px_2px_rgba(32,41,35,0.04),0_8px_24px_-14px_rgba(23,61,45,0.2)]">
      <div className="grid divide-stone-200 sm:grid-cols-3 sm:divide-x max-sm:divide-y">
        <Tile label="Total invoiced" caption="Billed for completed jobs" value={invoiced} loading={loading} dot="bg-forest" />
        <Tile label="Collected" caption="Cash and UPI received" value={collected} loading={loading} dot="bg-leaf" valueClass="text-success" />
        <Tile label="Outstanding" caption="Still to be collected" value={outstanding} loading={loading} dot="bg-harvest" valueClass={outstanding > 0 ? 'text-danger' : undefined} />
      </div>
      {!loading && summary && (
        <div className="border-t border-stone-200 bg-stone-50 px-5 py-3">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-semibold text-ink-soft">Collection progress</span>
            <span className="num font-display text-sm font-extrabold text-ink">{rate}% collected</span>
          </div>
          <div className="flex h-3 overflow-hidden rounded-full bg-stone-200" role="progressbar" aria-label="Share of invoiced amount collected" aria-valuemin={0} aria-valuemax={100} aria-valuenow={rate}>
            <div className="h-full bg-gradient-to-r from-leaf-500 to-leaf transition-[width] duration-200" style={{ width: `${rate}%` }} />
            <div className="h-full flex-1" style={{ backgroundImage: 'repeating-linear-gradient(135deg, #E3BC76 0 5px, #EDD3A0 5px 10px)' }} />
          </div>
          <div className="num mt-1.5 flex justify-between text-[11px] text-ink-muted"><span>{formatINR(collected)} in</span><span>{formatINR(outstanding)} owed</span></div>
        </div>
      )}
    </div>
  )
}
