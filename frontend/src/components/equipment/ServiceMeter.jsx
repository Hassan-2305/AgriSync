import { formatNumber } from '../../utils/format'
import { cn } from '../../utils/cn'
import { SERVICE_WINDOW, hasHours, serviceState } from './equipmentUtils'

const BAR = { ok: 'bg-leaf', soon: 'bg-harvest', overdue: 'bg-danger' }
const TEXT = { ok: 'text-ink-muted', soon: 'text-warning', overdue: 'text-danger' }

/** Engine hours with a bar towards the next service. Renders a dash for machines without an hour meter. */
export function ServiceMeter({ equipment, compact }) {
  if (!hasHours(equipment)) return <p className="text-xs text-ink-faint">No hour meter</p>
  const state = serviceState(equipment)
  const left = equipment.hours_to_service
  const filled = Math.min(100, Math.max(4, ((SERVICE_WINDOW - left) / SERVICE_WINDOW) * 100))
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
        className={cn('mt-1.5 overflow-hidden rounded-full bg-stone-200', compact ? 'h-1' : 'h-1.5')}
      >
        <div className={cn('h-full rounded-full', BAR[state])} style={{ width: `${filled}%` }} />
      </div>
    </div>
  )
}
