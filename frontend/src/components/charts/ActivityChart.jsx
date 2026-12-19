import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { format, parseISO } from 'date-fns'
import { CHART_COLORS } from '../../utils/constants'
import { EmptyState } from '../ui'
import { BarChart3 } from 'lucide-react'

const tickDate = (d) => format(parseISO(d), 'd MMM')
const SERIES = [
  { key: 'created', name: 'Created', color: CHART_COLORS.created },
  { key: 'completed', name: 'Completed', color: CHART_COLORS.completed },
]
const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  return (
    <div className="min-w-[9rem] rounded-lg border border-stone-200 bg-white px-3 py-2.5 shadow-lg">
      <p className="micro-label mb-1.5">{tickDate(label)}</p>
      {payload.map((p) => (
        <p key={p.dataKey} className="flex items-center justify-between gap-4 text-xs text-ink-soft">
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: p.color }} />{p.name}</span>
          <b className="num font-display text-sm text-ink">{p.value}</b>
        </p>
      ))}
    </div>
  )
}

/** Bookings created vs completed per day (dashboard `activity`, last 14 days). */
export function ActivityChart({ data }) {
  const total = data.reduce((n, d) => n + d.created + d.completed, 0)
  if (!data.length || total === 0) {
    return <EmptyState icon={BarChart3} title="No booking activity yet" description="Created and completed bookings will appear here day by day." />
  }
  const summary = `Bookings created and completed per day for the last ${data.length} days`
  const sums = SERIES.map((s) => ({ ...s, total: data.reduce((n, d) => n + d[s.key], 0) }))
  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-2">
        {sums.map((s) => (
          <li key={s.key} className="flex items-center gap-2 rounded-full border border-stone-200 bg-stone-50 py-1 pl-2.5 pr-3 text-xs font-medium text-ink-soft">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} aria-hidden />{s.name}<b className="num font-display text-ink">{s.total}</b>
          </li>
        ))}
      </ul>
      <div role="img" aria-label={summary} className="h-72 w-full lg:h-[22rem]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 4, left: -22, bottom: 0 }} barCategoryGap="26%" barGap={3}>
            <CartesianGrid vertical={false} stroke="#E4E1D5" strokeDasharray="3 5" />
            <XAxis dataKey="date" type="category" scale="band" tickFormatter={tickDate} tick={{ fontSize: 11, fill: '#5C665F' }} tickLine={false} axisLine={{ stroke: '#D2CEBF' }} interval="preserveStartEnd" minTickGap={12} />
            <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#5C665F' }} tickLine={false} axisLine={false} />
            <Tooltip cursor={{ fill: '#F1EFE7', radius: 4 }} content={<ChartTooltip />} />
            {SERIES.map((s) => (
              <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} radius={[4, 4, 1, 1]} maxBarSize={18} isAnimationActive={!reduceMotion()} animationDuration={500} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
