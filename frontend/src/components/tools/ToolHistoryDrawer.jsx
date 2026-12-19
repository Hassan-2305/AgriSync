import { Drawer, EmptyState, ErrorState, SkeletonRows, Badge } from '../ui'
import { toolHistory } from '../../services/tools'
import { useAsync } from '../../hooks/useAsync'
import { formatDate, formatINR } from '../../utils/format'
import { RENTAL_STATUS } from './toolStatus'

export function ToolHistoryDrawer({ open, onOpenChange, tool, isManager }) {
  const { data, loading, error, reload } = useAsync(() => toolHistory(tool.id), [tool?.id, open], { enabled: open && !!tool })
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title={tool ? `${tool.code} history` : 'History'} description={tool?.name}>
      {error ? <ErrorState message={error} onRetry={reload} /> : loading ? <div className="p-5"><SkeletonRows rows={4} /></div> : !data?.length ? (
        <EmptyState title="Never rented yet" description="Check-outs and returns for this tool will appear here." />
      ) : (
        <ol className="space-y-3 p-5">
          {data.map((r) => (
            <li key={r.id} className="rounded-md border border-stone-200 p-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold text-ink">{r.farmer_name}</p>
                <Badge tone={RENTAL_STATUS[r.status]?.tone} dot>{RENTAL_STATUS[r.status]?.label}</Badge>
              </div>
              <p className="mt-0.5 text-xs text-ink-muted">{r.village} - out {formatDate(r.checkout_at)}, due {formatDate(r.expected_return_date)}{r.actual_return_at ? `, back ${formatDate(r.actual_return_at)}` : ''}</p>
              <p className="mt-1.5 text-xs text-ink-soft">Out: {r.initial_condition}{r.initial_notes ? ` - ${r.initial_notes}` : ''}{r.return_condition ? ` | Back: ${r.return_condition}${r.damage_description ? ` - ${r.damage_description}` : ''}` : ''}</p>
              {isManager && r.settlement && (
                <p className="mt-1.5 text-xs font-semibold text-ink-soft">Charges {formatINR(r.settlement.total_charges)} - refund {formatINR(r.settlement.refund_due)}{r.balance_due > 0 ? ` - owes ${formatINR(r.balance_due)}` : ''}</p>
              )}
              {r.photos?.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {r.photos.map((p) => (
                    <a key={p.id} href={p.url} target="_blank" rel="noreferrer" aria-label={`${p.stage} photo`}>
                      <img src={p.url} alt={`${p.stage} photo`} loading="lazy" className="h-14 w-14 rounded border border-stone-200 object-cover" />
                    </a>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </Drawer>
  )
}
