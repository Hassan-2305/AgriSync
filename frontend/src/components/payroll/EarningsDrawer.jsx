import { Drawer, EmptyState, ErrorState, Skeleton } from '../ui'
import { useAsync } from '../../hooks/useAsync'
import { operatorEarnings } from '../../services/finance'
import { formatDate, formatINR, formatNumber } from '../../utils/format'

export function EarningsDrawer({ operatorId, onClose }) {
  const { data, loading, error, reload } = useAsync(() => operatorEarnings(operatorId), [operatorId], { enabled: !!operatorId })
  return (
    <Drawer open={!!operatorId} onOpenChange={(o) => !o && onClose()} title={data?.operator?.name ?? 'Operator'} description="Earnings history">
      {loading && !data ? <div className="p-5"><Skeleton className="h-40" /></div> : error ? <ErrorState message={error} onRetry={reload} /> : data && (
        <div className="space-y-4 p-4 sm:p-5">
          <div className="grid grid-cols-3 divide-x divide-stone-200 rounded-lg border border-stone-200 bg-white text-center">
            {[['Earned', data.totals.earned], ['Paid', data.totals.paid], ['Unpaid', data.totals.unpaid]].map(([l, v]) => <div key={l} className="p-3"><p className="micro-label">{l}</p><p className="font-kpi num text-lg">{formatINR(v)}</p></div>)}
          </div>
          <p className="num text-xs text-ink-muted">{formatNumber(data.totals.hours)} approved hours at {formatINR(data.operator.wage_rate)}/h</p>
          {data.entries.length === 0 ? <EmptyState title="No wage entries yet" description="Generate wages for a pay period to see earnings here." /> : (
            <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
              {data.entries.map((e) => (
                <li key={e.id} className="flex items-start justify-between gap-3 p-3 text-sm">
                  <div className="min-w-0"><p className="font-semibold">{e.service_name}</p><p className="num text-xs text-ink-muted">{formatDate(e.work_date)} - {e.booking_reference} - {formatNumber(e.approved_hours)} h{Number(e.overtime_hours) > 0 && ` (${formatNumber(e.overtime_hours)} h overtime)`}</p></div>
                  <div className="text-right"><p className="num font-bold">{formatINR(e.amount)}</p><p className={`text-xs font-semibold ${e.status === 'paid' ? 'text-success' : 'text-ink-muted'}`}>{e.status}</p></div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Drawer>
  )
}
