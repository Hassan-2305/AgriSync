import { Furrow } from '../ui'
import { CountUp } from './CountUp'
import { hourOfDay } from '../../utils/format'

const STAGES = [
  { key: 'pending', label: 'Pending', color: '#D6A354' },
  { key: 'scheduled', label: 'Scheduled', color: '#6FB3C4' },
  { key: 'in_progress', label: 'In progress', color: '#FFFFFF' },
  { key: 'completed', label: 'Completed', color: '#9FBF7F' },
]

const DAY_START = 6
const DAY_END = 18
const pct = (h) => ((Math.min(Math.max(h, DAY_START), DAY_END) - DAY_START) / (DAY_END - DAY_START)) * 100
const barTone = { scheduled: 'bg-[#6FB3C4]', in_progress: 'bg-white', completed: 'bg-leaf-300', pending: 'bg-harvest' }

/** Compact 06-18 strip of today's jobs, one hairline lane per job (max 8) with a "now" marker. Additive: only renders with `schedule`. */
function DispatchStrip({ schedule }) {
  const jobs = schedule.slice(0, 8)
  const nowH = hourOfDay(new Date().toISOString())
  const showNow = nowH >= DAY_START && nowH <= DAY_END
  return (
    <div className="mt-7" aria-hidden>
      <div className="relative mb-1.5 h-3 text-[10px] font-semibold text-white/60">
        {[6, 9, 12, 15, 18].map((h) => (
          <span key={h} className={`num absolute ${h === DAY_END ? '-translate-x-full' : h === DAY_START ? '' : '-translate-x-1/2'}`} style={{ left: `${pct(h)}%` }}>{String(h).padStart(2, '0')}</span>
        ))}
      </div>
      <div className="relative space-y-1 rounded-md bg-black/15 px-0 py-2 ring-1 ring-inset ring-white/10">
        {[9, 12, 15].map((h) => <span key={h} className="absolute inset-y-0 w-px bg-white/10" style={{ left: `${pct(h)}%` }} />)}
        {jobs.map((j) => {
          const s = hourOfDay(j.start)
          let e = hourOfDay(j.end)
          if (e <= s) e = DAY_END
          return (
            <div key={j.booking} className="relative h-1.5">
              <span className={`absolute inset-y-0 rounded-full ${barTone[j.status] ?? 'bg-white/60'}`} style={{ left: `${pct(s)}%`, width: `${Math.max(pct(e) - pct(s), 1.5)}%` }} />
            </div>
          )
        })}
        {showNow && <span className="absolute -inset-y-1 w-px bg-harvest shadow-[0_0_8px_rgba(214,163,84,0.9)]" style={{ left: `${pct(nowH)}%` }}><span className="absolute -top-0.5 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-harvest" /></span>}
      </div>
    </div>
  )
}

/** Primary editorial block: today's dispatch count + the whole booking pipeline as one segmented bar. */
export function OperationsBlock({ totals, todayCount, schedule }) {
  const sum = STAGES.reduce((n, s) => n + totals[s.key], 0) || 1
  return (
    <section aria-label="Today's operations" className="relative h-full overflow-hidden rounded-lg bg-gradient-to-br from-forest-600 via-forest to-forest-800 p-5 text-white shadow-lg sm:p-7">
      <Furrow className="text-white/[0.09]" lines={14} amplitude={14} />
      <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-harvest/20 blur-3xl" aria-hidden />
      <div className="relative">
        <p className="micro-label flex items-center gap-2 !text-harvest-200">
          <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full rounded-full bg-harvest opacity-60 motion-safe:animate-ping" /><span className="relative inline-flex h-2 w-2 rounded-full bg-harvest" /></span>
          Today's operations
        </p>
        <div className="mt-4 flex items-end gap-4">
          <span className="font-kpi text-[6.5rem] leading-[0.82] tracking-[-0.06em] sm:text-[8.5rem]"><CountUp value={todayCount} /></span>
          <span className="pb-2 text-sm leading-snug text-white/80">{todayCount === 1 ? 'job' : 'jobs'} on today's<br />dispatch across<br />the fleet</span>
        </div>

        {schedule && schedule.length > 0 && <DispatchStrip schedule={schedule} />}

        <div className="mt-6 flex h-2 gap-0.5 overflow-hidden rounded-full bg-white/10" role="img" aria-label={STAGES.map((s) => `${totals[s.key]} ${s.label.toLowerCase()}`).join(', ')}>
          {STAGES.map((s) => totals[s.key] > 0 && <div key={s.key} style={{ width: `${(totals[s.key] / sum) * 100}%`, background: s.color }} className="rounded-full" />)}
        </div>
        <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          {STAGES.map((s) => (
            <li key={s.key}>
              <p className="flex items-center gap-1.5 text-xs font-medium text-white/80"><span className="h-2 w-2 rounded-full" style={{ background: s.color }} />{s.label}</p>
              <p className="font-kpi mt-0.5 text-[1.75rem] leading-none"><CountUp value={totals[s.key]} /></p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
