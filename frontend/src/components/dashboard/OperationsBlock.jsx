import { Furrow } from '../ui'

const STAGES = [
  { key: 'pending', label: 'Pending', color: '#D6A354' },
  { key: 'scheduled', label: 'Scheduled', color: '#6FB3C4' },
  { key: 'in_progress', label: 'In progress', color: '#FFFFFF' },
  { key: 'completed', label: 'Completed', color: '#729B50' },
]

/** Primary editorial block: today's dispatch count + the whole booking pipeline as one segmented bar. */
export function OperationsBlock({ totals, todayCount }) {
  const sum = STAGES.reduce((n, s) => n + totals[s.key], 0) || 1
  return (
    <section aria-label="Today's operations" className="relative overflow-hidden rounded-md bg-forest p-5 text-white sm:p-6">
      <Furrow className="text-white/10" lines={12} amplitude={14} />
      <div className="relative">
        <p className="micro-label !text-harvest-200">Today's operations</p>
        <div className="mt-3 flex items-end gap-3">
          <span className="font-kpi text-7xl leading-none sm:text-8xl">{todayCount}</span>
          <span className="pb-2 text-sm text-white/75">{todayCount === 1 ? 'job' : 'jobs'} on today's dispatch<br />across the fleet</span>
        </div>
        <div className="mt-6 flex h-2.5 overflow-hidden rounded-sm bg-white/10" role="img" aria-label={STAGES.map((s) => `${totals[s.key]} ${s.label.toLowerCase()}`).join(', ')}>
          {STAGES.map((s) => totals[s.key] > 0 && <div key={s.key} style={{ width: `${(totals[s.key] / sum) * 100}%`, background: s.color }} className="border-r border-forest last:border-0" />)}
        </div>
        <ul className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
          {STAGES.map((s) => (
            <li key={s.key}>
              <p className="flex items-center gap-1.5 text-xs text-white/75"><span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />{s.label}</p>
              <p className="font-kpi text-2xl">{totals[s.key]}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
