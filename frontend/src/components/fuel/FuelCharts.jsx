import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Fuel } from 'lucide-react'
import { EmptyState } from '../ui'
import { formatINR, formatNumber } from '../../utils/format'

const reduceMotion = () => typeof window !== 'undefined' && (window.innerWidth < 640 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
const short = (label) => label.split(' ')[0]

function Tip({ active, payload, unit }) {
  if (!active || !payload?.length) return null
  const row = payload[0].payload
  return (
    <div className="rounded-lg border border-stone-200 bg-white px-3 py-2.5 text-xs shadow-lg">
      <p className="font-display text-sm font-bold text-ink">{row.label}</p>
      <p className="mt-1 text-ink-soft">{unit === 'inr' ? <>Spend <b className="num text-ink">{formatINR(row.spend)}</b></> : <>Consumption <b className="num text-ink">{row.litres_per_hour} L/h</b></>}</p>
      <p className="text-ink-muted">{formatNumber(row.litres)} L over {row.fills} fills{row.flagged ? ` · ${row.flagged} for review` : ''}</p>
    </div>
  )
}

/** Horizontal bars: diesel spend per machine. Machines with fills flagged for review get the harvest colour. */
export function SpendByMachineChart({ machines }) {
  if (!machines.length) return <EmptyState icon={Fuel} title="No fuel fills in this period" description="Fills recorded by operators on jobs, or added by you, show up here." />
  const data = machines.slice(0, 12)
  return (
    <div role="img" aria-label={`Diesel spend per machine. Highest: ${data[0].label}, ${formatINR(data[0].spend)}.`} style={{ height: Math.max(220, data.length * 34 + 30) }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid horizontal={false} stroke="#E4E1D5" strokeDasharray="3 5" />
          <XAxis type="number" tick={{ fontSize: 11, fill: '#5C665F' }} tickLine={false} axisLine={false} tickFormatter={(v) => (v >= 1000 ? `${v / 1000}k` : v)} />
          <YAxis type="category" dataKey="label" width={74} tick={{ fontSize: 11, fill: '#3A453E' }} tickFormatter={short} tickLine={false} axisLine={false} />
          <Tooltip cursor={{ fill: '#F1EFE7' }} content={<Tip unit="inr" />} />
          <Bar dataKey="spend" radius={[0, 4, 4, 0]} maxBarSize={20} isAnimationActive={!reduceMotion()} animationDuration={450}>
            {data.map((m) => <Cell key={m.equipment} fill={m.flagged ? '#D6A354' : '#173D2D'} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Litres per engine hour per machine, with the fleet median as a reference line. */
export function ConsumptionChart({ machines, median }) {
  const data = machines.filter((m) => m.litres_per_hour)
  if (!data.length) return <EmptyState icon={Fuel} title="Not enough meter readings yet" description="Consumption needs at least two fills with hour-meter readings for a machine." />
  return (
    <div role="img" aria-label="Diesel litres per engine hour for each machine" style={{ height: Math.max(220, data.length * 34 + 30) }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid horizontal={false} stroke="#E4E1D5" strokeDasharray="3 5" />
          <XAxis type="number" tick={{ fontSize: 11, fill: '#5C665F' }} tickLine={false} axisLine={false} unit=" L/h" />
          <YAxis type="category" dataKey="label" width={74} tick={{ fontSize: 11, fill: '#3A453E' }} tickFormatter={short} tickLine={false} axisLine={false} />
          <Tooltip cursor={{ fill: '#F1EFE7' }} content={<Tip />} />
          {median ? <ReferenceLine x={median} stroke="#8F6521" strokeDasharray="4 4" label={{ value: `median ${median}`, position: 'insideTopRight', fontSize: 10, fill: '#8F6521' }} /> : null}
          <Bar dataKey="litres_per_hour" radius={[0, 4, 4, 0]} maxBarSize={20} isAnimationActive={!reduceMotion()} animationDuration={450}>
            {data.map((m) => <Cell key={m.equipment} fill={m.flagged ? '#D6A354' : '#729B50'} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
