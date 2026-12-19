import { CalendarX2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { EmptyState, StatusBadge } from '../ui'
import { hourOfDay, formatTime } from '../../utils/format'
import { cn } from '../../utils/cn'

const DAY_START = 6
const DAY_END = 18
const HOURS = Array.from({ length: (DAY_END - DAY_START) / 3 + 1 }, (_, i) => DAY_START + i * 3)
const pct = (h) => ((Math.min(Math.max(h, DAY_START), DAY_END) - DAY_START) / (DAY_END - DAY_START)) * 100
const barColor = { scheduled: 'bg-info', in_progress: 'bg-forest', completed: 'bg-leaf', pending: 'bg-harvest' }
const nowH = () => hourOfDay(new Date().toISOString())

/** Today's jobs on a 06:00-18:00 axis. Jobs running past 18:00 (or overnight) are clipped at the edge. */
export function DispatchTimeline({ items }) {
  if (!items.length) {
    return <EmptyState icon={CalendarX2} title="Nothing dispatched today" description="Scheduled jobs for today will line up here with machines and operators." />
  }
  const now = nowH()
  const showNow = now >= DAY_START && now <= DAY_END
  return (
    <div>
      <div className="mb-2 hidden grid-cols-[minmax(0,14rem)_1fr] gap-4 sm:grid" aria-hidden>
        <span />
        <div className="relative h-4">
          {HOURS.map((h) => (
            <span key={h} className={`num absolute text-[11px] text-ink-muted ${h === DAY_END ? "-translate-x-full" : h === DAY_START ? "" : "-translate-x-1/2"}`} style={{ left: `${pct(h)}%` }}>{String(h).padStart(2, '0')}:00</span>
          ))}
        </div>
      </div>
      <ul className="divide-y divide-stone-200/70">
        {items.map((j) => {
          const left = pct(hourOfDay(j.start))
          const startH = hourOfDay(j.start)
          let endH = hourOfDay(j.end)
          if (endH <= startH) endH = DAY_END // spans past midnight
          const width = Math.max(pct(endH) - left, 2)
          return (
            <li key={j.booking} className="grid gap-x-4 gap-y-2 py-3.5 sm:grid-cols-[minmax(0,14rem)_1fr] sm:items-center">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Link to="/bookings" className="num text-xs font-bold text-forest-500 underline-offset-2 hover:underline">{j.reference}</Link>
                  <StatusBadge kind="booking" status={j.status} />
                </div>
                <p className="mt-1 truncate text-sm font-semibold">{j.farmer_name} <span className="font-normal text-ink-muted">- {j.village_name}</span></p>
                <p className="truncate text-xs text-ink-muted">
                  {j.service_name} - <span className="num">{formatTime(j.start)}-{formatTime(j.end)}</span>
                  {j.equipment.length > 0 && <> - {j.equipment.join(', ')}</>}{j.operator && <> - {j.operator}</>}
                </p>
              </div>
              <div className="relative h-6 overflow-hidden rounded-md bg-stone-100/90 ring-1 ring-inset ring-stone-200/70" aria-hidden>
                {HOURS.slice(1, -1).map((h) => <span key={h} className="absolute inset-y-0 w-px bg-stone-200" style={{ left: `${pct(h)}%` }} />)}
                <span className={cn('absolute inset-y-1 rounded-full shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]', barColor[j.status] ?? 'bg-stone-400')} style={{ left: `${left}%`, width: `${width}%` }} />
                {showNow && <span className="absolute inset-y-0 w-px bg-harvest-500" style={{ left: `${pct(now)}%` }} />}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
