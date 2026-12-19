import { Receipt, Wallet } from 'lucide-react'
import { Badge, Button, EmptyState } from '../ui'
import { formatDate, formatINR } from '../../utils/format'

/** Manager only: returned tools waiting for settlement, and settled rentals where the farmer still owes. */
export function SettleQueue({ returned, owing, onSettle, onPay }) {
  if (!returned.length && !owing.length) return <EmptyState icon={Receipt} title="Nothing to settle" description="Returned tools waiting for a deposit settlement, and unpaid balances, appear here." />
  return (
    <div className="space-y-7">
      {returned.length > 0 && (
        <section aria-label="To settle">
          <h3 className="micro-label mb-3">Returned - deposit not settled yet</h3>
          <ul className="grid gap-3 lg:grid-cols-2">
            {returned.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 rounded-md border border-stone-200 bg-white p-4 shadow-sm">
                <div className="min-w-0">
                  <p className="font-kpi text-xl">{r.tool_code}</p>
                  <p className="truncate text-sm font-semibold">{r.farmer_name}</p>
                  <p className="truncate text-xs text-ink-muted">Back {formatDate(r.actual_return_at)} - condition {r.return_condition}</p>
                  {r.return_condition === 'damaged' && <p className="mt-1 truncate text-xs text-danger">{r.damage_description}</p>}
                </div>
                <Button size="sm" onClick={() => onSettle(r)}>Settle</Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {owing.length > 0 && (
        <section aria-label="Balances owed">
          <h3 className="micro-label mb-3">Farmers who still owe a balance</h3>
          <ul className="grid gap-3 lg:grid-cols-2">
            {owing.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 rounded-md border border-danger-border bg-white p-4 shadow-sm">
                <div className="min-w-0">
                  <p className="flex items-center gap-2"><span className="font-kpi text-xl">{r.tool_code}</span><Badge tone={r.status === 'written_off' ? 'neutral' : 'success'}>{r.status === 'written_off' ? 'Written off' : 'Settled'}</Badge></p>
                  <p className="truncate text-sm font-semibold">{r.farmer_name} - {r.village}</p>
                  <p className="text-xs text-ink-muted">Charges exceeded the deposit</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-kpi text-xl text-danger">{formatINR(r.balance_due)}</p>
                  <Button size="sm" variant="secondary" className="mt-1" icon={<Wallet className="h-3.5 w-3.5" />} onClick={() => onPay(r)}>Record payment</Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
