import { EQUIPMENT_CATEGORIES } from '../../utils/constants'
import { cn } from '../../utils/cn'

/** One tile per category: total count + available / maintenance / out-of-service. Click to filter. */
export function CategoryStrip({ equipment, selected, onSelect }) {
  const tiles = Object.entries(EQUIPMENT_CATEGORIES).map(([key, label]) => {
    const items = equipment.filter((e) => e.category === key)
    return {
      key, label, total: items.length,
      available: items.filter((e) => e.status === 'available').length,
      maintenance: items.filter((e) => e.status === 'maintenance').length,
      out: items.filter((e) => e.status === 'out_of_service').length,
    }
  }).filter((t) => t.total > 0)

  return (
    <div className="w-full min-w-0 max-w-full overflow-hidden"><div className="thin-scroll flex gap-2 overflow-x-auto pb-1 md:grid md:grid-cols-3 md:overflow-visible md:pb-0 xl:grid-cols-6" role="group" aria-label="Filter by category">
      {tiles.map((t) => {
        const active = selected === t.key
        return (
          <button
            key={t.key} type="button" aria-pressed={active} onClick={() => onSelect(active ? '' : t.key)}
            className={cn(
              'relative min-w-[9.5rem] shrink-0 rounded-md border p-3 text-left transition-colors md:min-w-0',
              active ? 'border-forest bg-forest text-white' : 'border-stone-200 bg-white hover:border-stone-400',
            )}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className={cn('truncate text-xs font-semibold', active ? 'text-forest-100' : 'text-ink-muted')}>{t.label}</span>
              <span className="font-kpi text-2xl leading-none">{t.total}</span>
            </div>
            <div className={cn('mt-2.5 flex gap-3 text-xs', active ? 'text-forest-100' : 'text-ink-muted')}>
              <Dot color="bg-leaf" n={t.available} label="available" />
              {t.maintenance > 0 && <Dot color="bg-harvest" n={t.maintenance} label="under maintenance" />}
              {t.out > 0 && <Dot color="bg-danger" n={t.out} label="out of service" />}
            </div>
          </button>
        )
      })}
    </div></div>
  )
}

function Dot({ color, n, label }) {
  return (
    <span className="num inline-flex items-center gap-1" title={`${n} ${label}`}>
      <span className={cn('h-2 w-2 rounded-full', color)} aria-hidden />
      <span className="sr-only">{label}:</span>{n}
    </span>
  )
}
