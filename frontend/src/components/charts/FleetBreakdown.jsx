import { Tractor } from 'lucide-react'
import { CHART_COLORS } from '../../utils/constants'
import { EmptyState } from '../ui'

const SEGMENTS = [
  { key: 'in_use', label: 'In use', color: CHART_COLORS.inUse },
  { key: 'available', label: 'Available', color: CHART_COLORS.available },
  { key: 'maintenance', label: 'Maintenance', color: CHART_COLORS.maintenance },
  { key: 'out_of_service', label: 'Out of service', color: CHART_COLORS.outOfService },
]

/** Stacked horizontal bar per equipment category. Plain divs: simpler and more legible than a chart lib here. */
export function FleetBreakdown({ data }) {
  if (!data.length) return <EmptyState icon={Tractor} title="No equipment yet" description="Add machines in Equipment to see availability." />
  return (
    <div>
      <ul className="space-y-3.5">
        {data.map((row) => (
          <li key={row.category}>
            <div className="mb-1 flex items-baseline justify-between text-xs">
              <span className="font-semibold text-ink">{row.label}</span>
              <span className="num text-ink-muted"><b className="text-ink">{row.available}</b> of {row.total} free</span>
            </div>
            <div className="flex h-3 overflow-hidden rounded-sm bg-stone-200" role="img"
              aria-label={`${row.label}: ${SEGMENTS.map((s) => `${row[s.key]} ${s.label.toLowerCase()}`).join(', ')}`}>
              {SEGMENTS.map((s) => row[s.key] > 0 && (
                <div key={s.key} style={{ width: `${(row[s.key] / row.total) * 100}%`, background: s.color }} title={`${s.label}: ${row[s.key]}`} className="border-r border-white/70 last:border-0" />
              ))}
            </div>
          </li>
        ))}
      </ul>
      <ul className="mt-5 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-stone-200 pt-3 text-xs text-ink-soft">
        {SEGMENTS.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />{s.label}</li>
        ))}
      </ul>
    </div>
  )
}
