import { AlertTriangle } from 'lucide-react'
import { serviceColour } from './timelineUtils'

const Swatch = ({ className, children }) => <span className="flex items-center gap-1.5"><span className={`h-3.5 w-6 rounded-sm ring-1 ring-inset ${className}`} aria-hidden />{children}</span>

/** Explains block colours, the hatched "not available" rows, conflicts and the per-service stripe. */
export function TimelineLegend({ services }) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-soft" aria-label="Legend">
      <Swatch className="bg-info-soft ring-info-border">Scheduled</Swatch>
      <Swatch className="bg-forest ring-forest-700">In progress</Swatch>
      <Swatch className="bg-leaf-100 ring-leaf-300">Completed</Swatch>
      <span className="flex items-center gap-1.5 text-danger"><span className="flex h-3.5 w-6 items-center justify-center rounded-sm bg-danger-soft ring-2 ring-danger" aria-hidden><AlertTriangle className="h-2.5 w-2.5" /></span>Conflict: machine unavailable</span>
      <span className="flex items-center gap-1.5"><span className="h-3.5 w-6 rounded-sm ring-1 ring-inset ring-stone-300" style={{ backgroundImage: 'repeating-linear-gradient(135deg, #E4E1D5 0 3px, #F6F5EF 3px 6px)' }} aria-hidden />Maintenance / out of service</span>
      {services.length > 0 && (
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="micro-label">Stripe = service</span>
          {services.map((s) => <span key={s} className="flex items-center gap-1"><span className="h-3.5 w-1 rounded-sm" style={{ background: serviceColour(s) }} aria-hidden />{s}</span>)}
        </span>
      )}
    </div>
  )
}
