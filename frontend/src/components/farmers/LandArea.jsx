import { formatNumber } from '../../utils/format'

/** "12 bigha" with "= 3 acres" underneath (acres omitted when the unit is already acres). */
export function LandArea({ farmer }) {
  return (
    <div className="num">
      <p className="font-medium">{formatNumber(farmer.land_area)} {farmer.land_unit_code}</p>
      {farmer.land_unit_code !== 'acre' && <p className="text-xs text-ink-muted">= {formatNumber(farmer.area_acres)} acres</p>}
    </div>
  )
}
