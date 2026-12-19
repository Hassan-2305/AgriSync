import { EQUIPMENT_CATEGORIES } from '../../utils/constants'
import { CategoryIcon } from './CategoryIcon'

import { cn } from '../../utils/cn'

/** Counts by display state. "In use" = busy right now; the rest follow the stored status. */
export const fleetCounts = (items) => {
  const inUse = items.filter((e) => e.in_use_now && e.status === 'available').length
  const maintenance = items.filter((e) => e.status === 'maintenance').length
  const out = items.filter((e) => e.status === 'out_of_service').length
  return { total: items.length, inUse, maintenance, out, available: items.length - inUse - maintenance - out }
}

/** Tiny stacked status bar: available / in use / maintenance (hatched) / out of service. */
export function StackedBar({ c, className, onDark }) {
  const seg = (n, cls, style) => n > 0 && <span className={cn('h-full', cls)} style={{ flexGrow: n, ...style }} />
  return (
    <div className={cn('flex h-2 w-full gap-px overflow-hidden rounded-full', onDark ? 'bg-white/20' : 'bg-stone-200', className)} aria-hidden>
      {seg(c.available, onDark ? 'bg-leaf-300' : 'bg-leaf-400')}
      {seg(c.inUse, onDark ? 'bg-white' : 'bg-forest')}
      {seg(c.maintenance, 'bg-harvest-400', { backgroundImage: 'repeating-linear-gradient(135deg, rgba(255,255,255,0.55) 0 2px, transparent 2px 4px)' })}
      {seg(c.out, 'bg-danger')}
    </div>
  )
}

/** One tile per category: total count + stacked status bar. Click to filter. */
export function CategoryStrip({ equipment, selected, onSelect }) {
  const tiles = Object.entries(EQUIPMENT_CATEGORIES).map(([key, label]) => ({ key, label, c: fleetCounts(equipment.filter((e) => e.category === key)) })).filter((t) => t.c.total > 0)

  return (
    <div className="w-full min-w-0 max-w-full overflow-hidden"><div className="thin-scroll flex gap-2 overflow-x-auto p-0.5 md:grid md:grid-cols-3 md:overflow-visible xl:grid-cols-6" role="group" aria-label="Filter by category">
      {tiles.map(({ key, label, c }) => {
        const active = selected === key
        const parts = [`${c.available} available`, c.inUse && `${c.inUse} in use`, c.maintenance && `${c.maintenance} under maintenance`, c.out && `${c.out} out of service`].filter(Boolean).join(', ')
        return (
          <button
            key={key} type="button" aria-pressed={active} onClick={() => onSelect(active ? '' : key)} title={parts}
            className={cn(
              'relative min-w-[9.5rem] shrink-0 rounded-md border p-3 text-left transition duration-150 active:scale-[0.98] md:min-w-0',
              active ? 'border-forest bg-forest text-white shadow-md' : 'border-stone-200 bg-white hover:-translate-y-0.5 hover:border-stone-400 hover:shadow-sm motion-reduce:hover:translate-y-0',
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className={cn('flex h-7 w-7 items-center justify-center rounded-md', active ? 'bg-white/15 text-white' : 'bg-forest-50 text-forest-500')}><CategoryIcon category={key} /></span>
              <span className="font-kpi text-2xl leading-none">{c.total}</span>
            </div>
            <p className={cn('mt-2 truncate text-xs font-semibold', active ? 'text-forest-100' : 'text-ink-muted')}>{label}</p>
            <StackedBar c={c} className="mt-2" onDark={active} />
            <p className={cn('num mt-1.5 truncate text-[11px]', active ? 'text-forest-100' : 'text-ink-muted')}>
              {c.available} ready{c.inUse > 0 && ` - ${c.inUse} busy`}{c.maintenance + c.out > 0 && ` - ${c.maintenance + c.out} down`}
            </p>
          </button>
        )
      })}
    </div></div>
  )
}

