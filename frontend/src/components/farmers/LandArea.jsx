import { formatNumber } from '../../utils/format'

/** Land holding with a proportional bar (scaled to `max` acres) and the acre equivalent. */
export function LandArea({ farmer, max = 25 }) {
  const acres = Number(farmer.area_acres) || 0
  const pct = Math.max(acres > 0 ? 4 : 0, Math.min(100, (acres / max) * 100))
  return (
    <div className="num min-w-[7.5rem]">
      <p className="flex items-baseline gap-1.5 text-sm font-semibold leading-none">
        {formatNumber(farmer.land_area)} <span className="text-xs font-medium text-ink-muted">{farmer.land_unit_code}</span>
        {farmer.land_unit_code !== 'acre' && <span className="text-xs font-normal text-ink-muted">= {formatNumber(acres)} ac</span>}
      </p>
      <div className="mt-1.5 h-1.5 w-full max-w-[9rem] overflow-hidden rounded-full bg-stone-200" role="img" aria-label={`${formatNumber(acres)} acres`}>
        <div className="h-full rounded-full bg-gradient-to-r from-leaf-400 to-forest-400 transition-[width] duration-200" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}
