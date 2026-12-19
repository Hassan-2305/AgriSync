import { formatINR } from '../../utils/format'
import { cn } from '../../utils/cn'

/** Invoiced vs cash collected vs still owed, with a proportional bar (collected / outstanding share of invoiced). */
export function FinanceStrip({ finance }) {
  const { invoiced, collected, outstanding } = finance
  const pct = invoiced > 0 ? Math.round((collected / invoiced) * 100) : 0
  const owedPct = invoiced > 0 ? Math.max(0, 100 - pct) : 0
  const cols = [
    { label: 'Invoiced', value: invoiced, note: 'Billed to farmers for completed jobs', dot: 'bg-forest' },
    { label: 'Collected', value: collected, note: 'Cash and UPI actually received', tone: 'text-success', dot: 'bg-leaf' },
    { label: 'Outstanding', value: outstanding, note: 'Still to be paid by farmers', tone: outstanding > 0 ? 'text-danger' : 'text-ink', dot: 'bg-danger' },
  ]
  return (
    <section aria-label="Finance" className="rounded-lg border border-stone-200 bg-white shadow-sm">
      <div className="grid divide-y divide-stone-200/80 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {cols.map((c, i) => (
          <div key={c.label} className="relative p-5 sm:p-6">
            <p className="micro-label flex items-center gap-2"><span className={cn('h-2 w-2 rounded-full', c.dot)} aria-hidden />{c.label}</p>
            <p className={cn('font-kpi mt-2.5 text-display-sm sm:text-[2.125rem]', c.tone)}>{formatINR(c.value)}</p>
            <p className="mt-1.5 text-xs text-ink-muted">{c.note}</p>
            {i > 0 && <span className="absolute -top-3 left-1/2 z-[1] flex h-6 w-6 -translate-x-1/2 items-center justify-center rounded-full border border-stone-200 bg-canvas text-xs font-bold text-ink-muted sm:-left-3 sm:top-1/2 sm:-translate-y-1/2 sm:translate-x-0" aria-hidden>{i === 1 ? '=' : '+'}</span>}
          </div>
        ))}
      </div>
      <div className="border-t border-stone-200/80 bg-stone-50/60 px-5 py-4 sm:px-6">
        <div className="mb-2 flex flex-wrap justify-between gap-x-4 text-xs text-ink-muted">
          <span>Collection progress</span><span className="num font-semibold text-ink">{pct}% of invoiced collected{owedPct > 0 && invoiced > 0 ? ` - ${owedPct}% still owed` : ''}</span>
        </div>
        <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-stone-200/70" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Share of invoiced amount collected">
          <div className="h-full rounded-full bg-gradient-to-r from-leaf-500 to-success transition-[width] duration-200" style={{ width: `${pct}%` }} />
          {owedPct > 0 && invoiced > 0 && <div className="h-full flex-1 rounded-full bg-danger/35" />}
        </div>
      </div>
    </section>
  )
}
