import { formatNumber } from '../../utils/format'
import { cn } from '../../utils/cn'
import { SERVICE_WINDOW, hasHours, serviceState } from './equipmentUtils'

const SEG = { ok: 'bg-leaf-400', soon: 'bg-harvest-400', overdue: 'bg-danger' }
const TEXT = { ok: 'text-ink-muted', soon: 'text-warning', overdue: 'text-danger' }
const SEGMENTS = 20

/** Engine hours with a segmented bar towards the next service. Renders a note for machines without an hour meter. */
export function ServiceMeter({ equipment, compact }) {
  if (!hasHours(equipment)) return <p className="text-xs text-ink-faint">No hour meter</p>
  const state = serviceState(equipment)
  const left = equipment.hours_to_service
  const lit = Math.min(SEGMENTS, Math.max(1, Math.round(((SERVICE_WINDOW - left) / SERVICE_WINDOW) * SEGMENTS)))
  const message = state === 'overdue' ? `Service overdue by ${formatNumber(Math.abs(left))} h` : `${formatNumber(left)} h to service`

  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="num text-ink-soft"><b className="text-ink">{formatNumber(equipment.engine_hours)}</b> h</span>
        <span className={cn('num font-semibold', TEXT[state])}>{message}</span>
      </div>
      <div
        role="progressbar" aria-label="Hours until next service" aria-valuemin={0} aria-valuemax={SERVICE_WINDOW} aria-valuenow={Math.round(Math.min(SERVICE_WINDOW, Math.max(0, SERVICE_WINDOW - left)))}
        title={`Next service at ${formatNumber(equipment.next_service_hours)} h. The bar fills over the last ${SERVICE_WINDOW} h before service.`}
        className={cn('mt-1.5 flex gap-[2px]', compact ? 'h-1.5' : 'h-2')}
      >
        {Array.from({ length: SEGMENTS }, (_, i) => <span key={i} className={cn('flex-1 rounded-[1px]', i < lit ? SEG[state] : 'bg-stone-200')} />)}
      </div>
    </div>
  )
}
