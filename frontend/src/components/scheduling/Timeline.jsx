import { useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { TimelineRow } from './TimelineRow'
import { DAY_HOURS, DAY_START, dayLabel, nowPosition } from './timelineUtils'
import { EQUIPMENT_CATEGORIES } from '../../utils/constants'
import { cn } from '../../utils/cn'

const hourLabels = Array.from({ length: DAY_HOURS }, (_, i) => DAY_START + i)

function Header({ days }) {
  return (
    <div className="flex border-b border-stone-300 bg-stone-50">
      <div className="sticky left-0 z-10 flex w-[var(--label)] shrink-0 items-end border-r border-stone-200 bg-stone-50 px-3 pb-1.5"><span className="micro-label">Resource</span></div>
      <div className="flex min-w-[var(--track)] flex-1">
        {days.map((d, i) => (
          <div key={d} className={cn('min-w-0 flex-1', i > 0 && 'border-l-2 border-stone-300')}>
            {days.length > 1 && <p className="num truncate border-b border-stone-200 px-2 py-1 text-[11px] font-bold text-ink">{dayLabel(d)}</p>}
            <div className="flex">
              {hourLabels.map((h) => (
                <span key={h} className="num min-w-0 flex-1 border-l border-stone-200 py-1.5 pl-1 text-[11px] text-ink-muted first:border-l-0">
                  {String(h).padStart(2, '0')}{days.length === 1 && ':00'}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * The Gantt board. Rows are machines grouped by category, then operators.
 * `days` is a list of YYYY-MM-DD (1 or 3). Reservations are positioned in TimelineRow / ReservationBlock.
 */
export function Timeline({ days, equipment, operators, reservations, onSelect }) {
  const [collapsed, setCollapsed] = useState({})

  const byResource = useMemo(() => {
    const map = new Map()
    reservations.forEach((r) => {
      const key = r.equipment ? `e${r.equipment}` : `o${r.operator}`
      map.set(key, [...(map.get(key) ?? []), r])
    })
    return map
  }, [reservations])

  const groups = useMemo(() => {
    const out = Object.entries(EQUIPMENT_CATEGORIES)
      .map(([category, label]) => ({ key: category, label, rows: equipment.filter((e) => e.category === category).map((e) => ({ id: `e${e.id}`, title: e.code, subtitle: e.name, status: e.status })) }))
      .filter((g) => g.rows.length)
    out.push({ key: 'operators', label: 'Operators', rows: operators.filter((o) => o.is_active).map((o) => ({ id: `o${o.id}`, title: o.name, subtitle: `Shift ${o.shift_start?.slice(0, 5)}-${o.shift_end?.slice(0, 5)}` })) })
    return out.filter((g) => g.rows.length)
  }, [equipment, operators])

  const now = nowPosition(days)
  const trackMin = days.length === 1 ? DAY_HOURS * 48 : days.length * DAY_HOURS * 34

  return (
    <div className="thin-scroll overflow-x-auto rounded-md border border-stone-200 bg-white" tabIndex={0} aria-label="Scheduling timeline, scrolls sideways">
      <div className="relative [--label:6.75rem] sm:[--label:10.5rem]" style={{ '--track': `${trackMin}px`, minWidth: `calc(var(--label) + ${trackMin}px)` }}>
        <Header days={days} />
        {groups.map((g) => {
          const isOpen = !collapsed[g.key]
          const booked = g.rows.filter((r) => byResource.has(r.id)).length
          return (
            <section key={g.key}>
              <div className="flex border-b border-stone-200 bg-stone-100">
                <button type="button" aria-expanded={isOpen} onClick={() => setCollapsed((c) => ({ ...c, [g.key]: isOpen }))}
                  className="sticky left-0 z-10 flex h-9 w-[var(--label)] shrink-0 items-center gap-1.5 border-r border-stone-200 bg-stone-100 px-2 text-left hover:bg-stone-200/60">
                  <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform', !isOpen && '-rotate-90')} aria-hidden />
                  <span className="truncate text-xs font-bold">{g.label}</span>
                  <span className="num shrink-0 text-[11px] text-ink-muted">{booked}/{g.rows.length}</span>
                </button>
              </div>
              {isOpen && g.rows.map((row) => (
                <TimelineRow key={row.id} {...row} reservations={byResource.get(row.id) ?? []} days={days} onSelect={onSelect} />
              ))}
            </section>
          )
        })}
        {days.length > 1 && (
          <div className="pointer-events-none absolute inset-y-0 left-[var(--label)] right-0 z-[4]" aria-hidden>
            {days.slice(1).map((d, i) => <span key={d} className="absolute inset-y-0 w-0.5 bg-stone-300" style={{ left: `${((i + 1) / days.length) * 100}%` }} />)}
          </div>
        )}
        {now !== null && (
          <div className="pointer-events-none absolute inset-y-0 left-[var(--label)] right-0 z-[5]" aria-hidden>
            <span className="absolute inset-y-0 w-0.5 bg-danger/70" style={{ left: `${now}%` }}>
              <span className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 rounded-sm bg-danger px-1 text-[10px] font-bold text-white">Now</span>
            </span>
          </div>
        )}
      </div>
    </div>
  )
}
