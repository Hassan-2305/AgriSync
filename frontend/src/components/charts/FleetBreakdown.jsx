import { Tractor } from 'lucide-react'
import { CHART_COLORS } from '../../utils/constants'
import { EmptyState } from '../ui'

const SEGMENTS = [
  { key: 'in_use', label: 'In use', color: CHART_COLORS.inUse },
  { key: 'available', label: 'Available', color: CHART_COLORS.available },
  { key: 'maintenance', label: 'Maintenance', color: CHART_COLORS.maintenance },
  { key: 'out_of_service', label: 'Out of service', color: CHART_COLORS.outOfService },
]

/** Donut: whole-fleet status split with "free of total" in the centre. */
function Ring({ sums, total }) {
  const r = 38
  const c = 2 * Math.PI * r
  let offset = 0
  return (
    <div className="relative h-28 w-28 shrink-0" role="img" aria-label={`Fleet: ${SEGMENTS.map((s) => `${sums[s.key]} ${s.label.toLowerCase()}`).join(', ')}`}>
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" stroke="#EFEDE4" strokeWidth="11" />
        {SEGMENTS.map((s) => {
          const len = total ? (sums[s.key] / total) * c : 0
          if (!len) return null
          const gap = len > 3 ? 1.2 : 0
          const el = <circle key={s.key} cx="50" cy="50" r={r} fill="none" stroke={s.color} strokeWidth="11" strokeDasharray={`${Math.max(len - gap, 0.5)} ${c}`} strokeDashoffset={-offset} />
          offset += len
          return el
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-kpi text-[1.75rem] leading-none">{sums.available}</span>
        <span className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">of {total} free</span>
      </div>
    </div>
  )
}

/** Fleet status ring + stacked horizontal bar per equipment category. Plain divs/SVG: simpler and more legible than a chart lib here. */
export function FleetBreakdown({ data }) {
  if (!data.length) return <EmptyState icon={Tractor} title="No equipment yet" description="Add machines in Equipment to see availability." />
  const sums = Object.fromEntries(SEGMENTS.map((s) => [s.key, data.reduce((n, r) => n + (r[s.key] || 0), 0)]))
  const total = data.reduce((n, r) => n + r.total, 0)
  return (
    <div>
      <div className="flex items-center gap-5">
        <Ring sums={sums} total={total} />
        <ul className="grid min-w-0 flex-1 grid-cols-2 gap-x-3 gap-y-3">
          {SEGMENTS.map((s) => (
            <li key={s.key} className="min-w-0">
              <p className="flex items-center gap-1.5 text-xs text-ink-muted"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} /><span className="truncate">{s.label}</span></p>
              <p className="font-kpi text-xl leading-tight">{sums[s.key]}</p>
            </li>
          ))}
        </ul>
      </div>
      <div className="hairline my-5" aria-hidden />
      <ul className="space-y-3.5">
        {data.map((row) => (
          <li key={row.category}>
            <div className="mb-1.5 flex items-baseline justify-between text-xs">
              <span className="font-semibold text-ink">{row.label}</span>
              <span className="num text-ink-muted"><b className="font-display text-sm text-ink">{row.available}</b> of {row.total} free</span>
            </div>
            <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-stone-200/70" role="img"
              aria-label={`${row.label}: ${SEGMENTS.map((s) => `${row[s.key]} ${s.label.toLowerCase()}`).join(', ')}`}>
              {SEGMENTS.map((s) => row[s.key] > 0 && (
                <div key={s.key} style={{ width: `${(row[s.key] / row.total) * 100}%`, background: s.color }} title={`${s.label}: ${row[s.key]}`} className="rounded-full" />
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
