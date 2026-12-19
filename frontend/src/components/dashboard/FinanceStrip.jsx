import { formatINR } from '../../utils/format'
import { cn } from '../../utils/cn'

/** Invoiced vs cash collected vs still owed, with a proportional bar (collected share of invoiced). */
export function FinanceStrip({ finance }) {
  const { invoiced, collected, outstanding } = finance
  const pct = invoiced > 0 ? Math.round((collected / invoiced) * 100) : 0
  const cols = [
    { label: 'Invoiced', value: invoiced, note: 'Billed to farmers for completed jobs' },
    { label: 'Collected', value: collected, note: 'Cash and UPI actually received', tone: 'text-success' },
    { label: 'Outstanding', value: outstanding, note: 'Still to be paid by farmers', tone: outstanding > 0 ? 'text-danger' : 'text-ink' },
  ]
  return (
    <section aria-label="Finance" className="rounded-md border border-stone-200 bg-white">
      <div className="grid divide-y divide-stone-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {cols.map((c) => (
          <div key={c.label} className="p-4 sm:p-5">
            <p className="micro-label">{c.label}</p>
            <p className={cn('font-kpi mt-1.5 text-3xl', c.tone)}>{formatINR(c.value)}</p>
            <p className="mt-1 text-xs text-ink-muted">{c.note}</p>
          </div>
        ))}
      </div>
      <div className="border-t border-stone-200 px-4 py-3 sm:px-5">
        <div className="mb-1.5 flex justify-between text-xs text-ink-muted">
          <span>Collection progress</span><span className="num font-semibold text-ink">{pct}% of invoiced collected</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-danger-soft" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Share of invoiced amount collected">
          <div className="h-full rounded-full bg-success transition-[width] duration-200" style={{ width: `${pct}%` }} />
        </div>
      </div>
    </section>
  )
}
