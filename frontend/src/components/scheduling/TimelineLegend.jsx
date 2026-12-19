import { AlertTriangle } from 'lucide-react'
import { serviceColour } from './timelineUtils'

/** A miniature reservation block, so the legend reads exactly like the board. */
const Chip = ({ className }) => (
  <span className={`flex h-4 w-7 items-center overflow-hidden rounded-[3px] ring-1 ring-inset ${className}`} aria-hidden><span className="h-full w-[3px] bg-harvest" /></span>
)

const Item = ({ swatch, children }) => <span className="flex items-center gap-1.5 whitespace-nowrap">{swatch}<span>{children}</span></span>

/** Explains block colours, the hatched "not available" rows, conflicts and the per-service stripe. */
export function TimelineLegend({ services }) {
  return (
    <div className="flex flex-col gap-2 rounded-md border border-stone-200 bg-white/70 px-3 py-2.5 text-xs text-ink-soft sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-2" aria-label="Legend">
      <span className="micro-label hidden sm:block">Legend</span>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Item swatch={<Chip className="bg-[#EAF3F5] ring-info-border" />}>Scheduled</Item>
        <Item swatch={<Chip className="bg-gradient-to-b from-forest-500 to-forest ring-forest-800" />}>In progress</Item>
        <Item swatch={<Chip className="bg-leaf-100 ring-leaf-300" />}>Completed</Item>
        <span className="flex items-center gap-1.5 whitespace-nowrap text-danger">
          <span className="flex h-4 w-7 items-center justify-center rounded-[3px] ring-2 ring-danger" style={{ backgroundImage: 'repeating-linear-gradient(135deg, #F8E5E0 0 4px, #F1D2CB 4px 8px)' }} aria-hidden><AlertTriangle className="h-2.5 w-2.5" /></span>
          Conflict
        </span>
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <span className="h-4 w-7 rounded-[3px] ring-1 ring-inset ring-stone-300" style={{ backgroundImage: 'repeating-linear-gradient(135deg, rgba(171,166,149,0.45) 0 3px, #F6F5EF 3px 6px)' }} aria-hidden />
          Maintenance / out of service
        </span>
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <span className="h-2.5 w-7 rounded-sm ring-1 ring-inset ring-harvest-300" style={{ backgroundImage: 'repeating-linear-gradient(135deg, rgba(214,163,84,0.55) 0 3px, rgba(251,245,234,0.95) 3px 6px)' }} aria-hidden />
          Est. travel
        </span>
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <span className="h-4 w-7 rounded-[3px] ring-1 ring-inset ring-[#C9BBDD]" style={{ backgroundImage: 'repeating-linear-gradient(135deg, rgba(123,94,167,0.3) 0 3px, rgba(240,235,247,0.95) 3px 6px)' }} aria-hidden />
          Operator leave
        </span>
        <span className="flex items-center gap-1.5 whitespace-nowrap"><span className="h-3.5 w-0.5 bg-danger" aria-hidden />Now</span>
      </div>
      {services.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:border-l sm:border-stone-200 sm:pl-5">
          <span className="micro-label">Stripe = service</span>
          {services.map((s) => <span key={s} className="flex items-center gap-1.5 whitespace-nowrap"><span className="h-3.5 w-1 rounded-full" style={{ background: serviceColour(s) }} aria-hidden />{s}</span>)}
        </div>
      )}
    </div>
  )
}
