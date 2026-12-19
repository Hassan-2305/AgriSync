import { TONES } from './mapShared'

const ITEMS = [
  ['depot', 'Depot', TONES.depot, 'rounded-[3px]'],
  ['villages', 'Village (number = open jobs)', TONES.village, 'rounded-full'],
  ['fields', 'Field / saved boundary', TONES.field, 'rounded-full'],
  ['jobs', 'Scheduled job (planned location)', TONES.scheduled, 'rounded-full'],
  ['breakdowns', 'Breakdown (last reported location)', TONES.breakdown, 'rounded-full'],
]

/** Layer toggles double as the legend. */
export function MapLegend({ layers, onToggle, counts }) {
  return (
    <ul className="space-y-1.5">
      {ITEMS.map(([key, label, color, shape]) => {
        const toggleKey = key === 'depot' ? null : key
        return (
          <li key={key}>
            <label className="flex min-h-[32px] cursor-pointer items-center gap-2.5 text-sm text-ink-soft">
              {toggleKey ? (
                <input type="checkbox" className="h-4 w-4 accent-forest" checked={layers[toggleKey]} onChange={() => onToggle(toggleKey)} />
              ) : <span className="h-4 w-4" />}
              <span className={`inline-block h-3.5 w-3.5 shrink-0 border-2 border-white shadow ${shape}`} style={{ background: color }} aria-hidden />
              <span className="min-w-0 flex-1 leading-tight">{label}</span>
              {counts?.[key] != null && <span className="text-xs tabular-nums text-ink-faint">{counts[key]}</span>}
            </label>
          </li>
        )
      })}
    </ul>
  )
}
