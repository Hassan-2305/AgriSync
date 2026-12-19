import { useMemo, useState } from 'react'
import { ChevronDown, Cog, Scissors, Sprout, Tractor, UserRound, Wheat, Wrench } from 'lucide-react'
import { TimelineRow } from './TimelineRow'
import { DAY_HOURS, DAY_START, dayLabel, nowLabel, nowPosition } from './timelineUtils'
import { EQUIPMENT_CATEGORIES } from '../../utils/constants'
import { cn } from '../../utils/cn'

const hourLabels = Array.from({ length: DAY_HOURS }, (_, i) => DAY_START + i)
const GROUP_ICON = { tractor: Tractor, rotavator: Cog, seed_drill: Sprout, combine_harvester: Wheat, straw_reaper: Scissors, small_tool: Wrench, operators: UserRound }

/** Ruler: hour numerals, tick marks every hour and half hour. */
function Header({ days }) {
  const ticks = {
    backgroundImage: [
      `repeating-linear-gradient(to right, #ABA695 0 1px, transparent 1px calc(100% / ${DAY_HOURS}))`,
      `repeating-linear-gradient(to right, #D2CEBF 0 1px, transparent 1px calc(100% / ${DAY_HOURS * 2}))`,
    ].join(','),
    backgroundSize: "100% 7px, 100% 4px", backgroundPosition: 'bottom', backgroundRepeat: 'no-repeat',
  }
  return (
    <div className="flex border-b border-stone-300 bg-stone-50">
      <div className="sticky left-0 z-10 flex w-[var(--label)] shrink-0 items-end border-r border-stone-200 bg-stone-50 px-3 pb-2"><span className="micro-label">Resource</span></div>
      <div className="flex min-w-[var(--track)] flex-1">
        {days.map((d, i) => (
          <div key={d} className={cn('min-w-0 flex-1', i > 0 && 'border-l-2 border-stone-300')}>
            {days.length > 1 && <p className="num truncate border-b border-stone-200 bg-white/60 px-2 py-1 text-[11px] font-bold text-ink">{dayLabel(d)}</p>}
            <div className="relative" style={ticks}>
              <div className="flex">
                {hourLabels.map((h) => (
                  <span key={h} className="num min-w-0 flex-1 overflow-hidden pb-[22px] pl-1 pt-1.5 text-[11px] font-medium text-ink-muted">
                    {(days.length <= 3 || h % 2 === 0) && String(h).padStart(2, '0')}{days.length === 1 && <span className="text-ink-faint">:00</span>}
                  </span>
                ))}
              </div>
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
export function Timeline({ days, equipment, operators, reservations, travel = [], leaves = [], onSelect, canMove, onDropMove, conflictFor, isDim, groupFilter = '', operatorFilter = '' }) {
  const [collapsed, setCollapsed] = useState({})

  const byResource = useMemo(() => {
    const map = new Map()
    reservations.forEach((r) => {
      const key = r.equipment ? `e${r.equipment}` : `o${r.operator}`
      map.set(key, [...(map.get(key) ?? []), r])
    })
    return map
  }, [reservations])
  const travelBy = useMemo(() => {
    const map = new Map()
    travel.forEach((t) => map.set(`${t.resource_type === 'equipment' ? 'e' : 'o'}${t.resource_id}`, [...(map.get(`${t.resource_type === 'equipment' ? 'e' : 'o'}${t.resource_id}`) ?? []), t]))
    return map
  }, [travel])
  const leaveBy = useMemo(() => {
    const map = new Map()
    leaves.forEach((l) => map.set(`o${l.operator}`, [...(map.get(`o${l.operator}`) ?? []), l]))
    return map
  }, [leaves])

  const groups = useMemo(() => {
    const out = Object.entries(EQUIPMENT_CATEGORIES)
      .map(([category, label]) => ({ key: category, label, rows: equipment.filter((e) => e.category === category).map((e) => ({ id: `e${e.id}`, resourceId: e.id, title: e.code, subtitle: e.name, status: e.status })) }))
      .filter((g) => g.rows.length)
    out.push({ key: 'operators', label: 'Operators', rows: operators.filter((o) => o.is_active && (!operatorFilter || String(o.id) === String(operatorFilter))).map((o) => ({ id: `o${o.id}`, resourceId: o.id, kind: 'operator', title: o.name, subtitle: `Shift ${o.shift_start?.slice(0, 5)}-${o.shift_end?.slice(0, 5)}` })) })
    return out.filter((g) => g.rows.length && (!groupFilter || g.key === groupFilter))
  }, [equipment, operators, groupFilter, operatorFilter])

  const now = nowPosition(days)
  const trackMin = days.length === 1 ? DAY_HOURS * 44 : days.length <= 3 ? days.length * DAY_HOURS * 36 : days.length * DAY_HOURS * 24

  return (
    <div className="thin-scroll overflow-x-auto rounded-lg border border-stone-200 bg-white shadow-[0_1px_2px_rgba(32,41,35,0.04),0_8px_24px_-12px_rgba(23,61,45,0.18)]" tabIndex={0} aria-label="Scheduling timeline, scrolls sideways">
      <div className="relative [--label:6.75rem] sm:[--label:11rem]" style={{ '--track': `${trackMin}px`, minWidth: `calc(var(--label) + ${trackMin}px)` }}>
        <Header days={days} />
        {groups.map((g) => {
          const isOpen = !collapsed[g.key]
          const booked = g.rows.filter((r) => byResource.has(r.id)).length
          const Icon = GROUP_ICON[g.key] ?? Cog
          const share = Math.round((booked / g.rows.length) * 100)
          return (
            <section key={g.key}>
              <button type="button" aria-expanded={isOpen} onClick={() => setCollapsed((c) => ({ ...c, [g.key]: isOpen }))}
                className="group/gh flex w-full items-center border-y border-stone-200 bg-gradient-to-r from-forest-50 to-stone-100 text-left transition-colors hover:from-forest-100/70 first:border-t-0">
                <span className="sticky left-0 z-10 flex h-9 w-[var(--label)] shrink-0 items-center gap-1.5 border-r border-stone-200 bg-forest-50 px-2 transition-colors group-hover/gh:bg-forest-100/80 sm:px-2.5">
                  <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform duration-150', !isOpen && '-rotate-90')} aria-hidden />
                  <Icon className="hidden h-3.5 w-3.5 shrink-0 text-forest-500 sm:block" strokeWidth={2} aria-hidden />
                  <span className="truncate font-display text-xs font-extrabold tracking-tight text-forest-700">{g.label}</span>
                </span>
                <span className="sticky left-[var(--label)] flex items-center gap-2 px-3 text-[11px] text-ink-muted">
                  <span className="num font-semibold text-ink-soft">{booked}/{g.rows.length} busy</span>
                  <span className="h-1 w-14 overflow-hidden rounded-full bg-stone-300/70" aria-hidden><span className="block h-full rounded-full bg-forest-400" style={{ width: `${share}%` }} /></span>
                </span>
              </button>
              {isOpen && g.rows.map((row) => (
                <TimelineRow key={row.id} {...row} reservations={byResource.get(row.id) ?? []} travel={travelBy.get(row.id) ?? []} leaves={leaveBy.get(row.id) ?? []}
                  days={days} onSelect={onSelect} canMove={canMove} onDropMove={onDropMove} conflictFor={conflictFor} isDim={isDim} />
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
            <span className="absolute inset-y-0 -ml-px w-[2px] bg-danger/80 shadow-[0_0_0_1px_rgba(255,255,255,0.6)]" style={{ left: `${now}%` }}>
              <span className={cn("absolute left-1/2 -translate-x-1/2 rounded-full bg-danger px-1.5 py-px text-[10px] font-bold leading-4 text-white shadow-sm", days.length > 1 ? "top-[44px]" : "top-[24px]")}><span className="num">{nowLabel()}</span></span>
              <span className="absolute -bottom-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-danger ring-2 ring-white" />
            </span>
          </div>
        )}
      </div>
    </div>
  )
}
