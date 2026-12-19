import { ArrowRight } from 'lucide-react'
import { Panel } from '../ui'
import { formatMetric, labelOf } from './shared'

const scalar = (v) => v === null || ['number', 'string', 'boolean'].includes(typeof v)

/** Before / after metric panels, computed by the backend from the actual results (nothing here is typed in). */
export default function MetricsCompare({ before, after, beforeLabel, afterLabel }) {
  const keys = [...new Set([...Object.keys(before || {}), ...Object.keys(after || {})])]
    .filter((k) => scalar(before?.[k] ?? null) && scalar(after?.[k] ?? null))
  return (
    <Panel title="Before and after" caption="Metrics from the actual run">
      <div className="mb-3 hidden grid-cols-[1fr_auto_1fr] gap-4 sm:grid">
        <p className="micro-label">{beforeLabel}</p><span /><p className="micro-label">{afterLabel}</p>
      </div>
      <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {keys.map((k) => {
          const b = before?.[k]
          const a = after?.[k]
          const changed = b !== undefined && a !== undefined && b !== a
          return (
            <li key={k} className="min-w-0 rounded border border-stone-200 p-3">
              <p className="text-sm text-ink-muted">{labelOf(k)}</p>
              <p className="mt-1 flex flex-wrap items-baseline gap-x-2 font-kpi text-lg">
                <span className="num text-ink-muted" title={beforeLabel}>{b === undefined ? '-' : formatMetric(k, b)}</span>
                <ArrowRight className="h-4 w-4 self-center text-ink-faint" aria-hidden />
                <span className={changed ? 'num text-forest-800' : 'num text-ink'} title={afterLabel}>{a === undefined ? '-' : formatMetric(k, a)}</span>
              </p>
            </li>
          )
        })}
      </ul>
      <p className="mt-3 text-xs text-ink-muted"><span className="font-semibold">Left:</span> {beforeLabel}. <span className="font-semibold">Right:</span> {afterLabel}.</p>
    </Panel>
  )
}
