import { formatNumber } from '../../utils/format'
import { cn } from '../../utils/cn'
import { SERVICE_WINDOW, hasHours, serviceState } from './equipmentUtils'

const STROKE = { ok: 'stroke-leaf-400', soon: 'stroke-harvest-400', overdue: 'stroke-danger' }
const TEXT = { ok: 'text-ink', soon: 'text-warning', overdue: 'text-danger' }

/** Circular engine-hours-to-service gauge. The ring fills over the last SERVICE_WINDOW hours before service. */
export function ServiceGauge({ equipment: e, size = 76, dim }) {
  if (!hasHours(e)) return null
  const state = serviceState(e)
  const left = e.hours_to_service
  const r = 28
  const c = 2 * Math.PI * r
  const frac = Math.min(1, Math.max(0.03, (SERVICE_WINDOW - left) / SERVICE_WINDOW))
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img"
      aria-label={state === 'overdue' ? `Service overdue by ${formatNumber(Math.abs(left))} hours` : `${formatNumber(left)} hours to service`}
      title={`Engine ${formatNumber(e.engine_hours)} h, service due at ${formatNumber(e.next_service_hours)} h`}>
      <svg viewBox="0 0 72 72" className="h-full w-full -rotate-90">
        <circle cx="36" cy="36" r={r} fill="none" strokeWidth="6" className="stroke-stone-200" />
        <circle cx="36" cy="36" r={r} fill="none" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${c * frac} ${c}`}
          className={cn('transition-[stroke-dasharray] duration-200', dim ? 'stroke-stone-400' : STROKE[state])} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className={cn('font-kpi text-base', dim ? 'text-ink-muted' : TEXT[state])}>{state === 'overdue' ? '-' : ''}{formatNumber(Math.abs(Math.round(left)))}</span>
        <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-wider text-ink-muted">{state === 'overdue' ? 'h over' : 'h left'}</span>
      </div>
    </div>
  )
}
