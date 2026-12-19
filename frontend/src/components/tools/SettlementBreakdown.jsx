import { formatINR } from '../../utils/format'
import { cn } from '../../utils/cn'

/** Every charge line, deposit, and the bottom line (refund OR outstanding), plus the plain-language 'why this amount'. */
export function SettlementBreakdown({ s, loading }) {
  if (!s) return null
  const bottom = s.outstanding > 0
    ? { label: 'Farmer still owes', value: s.outstanding, tone: 'text-danger bg-danger-soft border-danger-border' }
    : { label: 'Refund to farmer', value: s.refund_due, tone: 'text-success bg-success-soft border-success-border' }
  return (
    <div className={cn('transition-opacity duration-150', loading && 'opacity-60')} aria-live="polite">
      <dl className="divide-y divide-stone-200 rounded-md border border-stone-200 text-sm">
        {s.lines.map((l) => (
          <div key={l.code} className="flex items-start justify-between gap-3 px-3 py-2.5">
            <div className="min-w-0">
              <dt className="font-semibold text-ink">{l.label}</dt>
              <p className="text-xs text-ink-muted">{l.note}</p>
            </div>
            <dd className="num shrink-0 font-semibold">{formatINR(l.amount)}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-3 bg-stone-50 px-3 py-2.5 font-bold"><dt>Total charges</dt><dd className="num">{formatINR(s.total_charges)}</dd></div>
        <div className="flex justify-between gap-3 px-3 py-2.5"><dt className="text-ink-soft">Deposit held</dt><dd className="num">{formatINR(s.deposit_held)}</dd></div>
        <div className="flex justify-between gap-3 px-3 py-2.5"><dt className="text-ink-soft">Deposit applied to charges</dt><dd className="num">- {formatINR(s.deposit_applied)}</dd></div>
      </dl>
      <div className={cn('mt-3 flex items-center justify-between rounded-md border px-4 py-3', bottom.tone)}>
        <span className="text-sm font-bold">{bottom.label}</span>
        <span className="font-kpi text-2xl">{formatINR(bottom.value)}</span>
      </div>
      <details className="mt-3 rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-sm" open>
        <summary className="cursor-pointer font-semibold text-ink">Why this amount</summary>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-ink-soft">{s.explanation.map((t, i) => <li key={i}>{t}</li>)}</ul>
      </details>
    </div>
  )
}
