import { Bar, BarChart, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis } from 'recharts'
import { formatDate } from '../../utils/format'

/** Daily rainfall: past days solid, today outlined, forecast days lighter. Heavy days (>= heavyMm) in red. */
export function WeatherSparkline({ daily, heavyMm = 25, height = 64 }) {
  if (!daily?.length) return <div className="flex items-center justify-center rounded bg-stone-50 text-xs text-ink-faint" style={{ height }}>No rainfall data</div>
  const rows = daily.map((d) => ({ ...d, mm: Number(d.precip_mm) || 0 }))
  return (
    <div style={{ height }} className="border-b border-stone-300" role="img" aria-label={`Daily rainfall, ${rows.length} days`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 2, right: 0, left: 0, bottom: 0 }} barCategoryGap={2}>
          <XAxis dataKey="date" hide />
          <Tooltip cursor={{ fill: 'rgba(23,61,45,0.06)' }} content={({ active, payload }) => {
            if (!active || !payload?.length) return null
            const d = payload[0].payload
            return (
              <div className="rounded-md border border-stone-200 bg-white px-2.5 py-1.5 text-xs shadow-md">
                <p className="font-semibold">{formatDate(d.date)} <span className="font-normal text-ink-muted">({d.kind === 'forecast' ? 'forecast' : d.kind === 'today' ? 'today' : 'observed'})</span></p>
                <p className="tabular-nums">{d.mm.toFixed(1)} mm{d.pop != null && d.kind !== 'past' ? ` - ${d.pop}% chance` : ''}</p>
              </div>
            )
          }} />
          <ReferenceLine y={heavyMm} stroke="#B4432F" strokeDasharray="3 3" strokeOpacity={0.5} ifOverflow="hidden" />
          <Bar dataKey="mm" radius={[2, 2, 0, 0]} isAnimationActive={false}>
            {rows.map((r) => (
              <Cell key={r.date} fill={r.mm >= heavyMm ? '#B4432F' : '#2F5E45'} fillOpacity={r.kind === 'forecast' ? 0.45 : 1}
                stroke={r.kind === 'today' ? '#D6A354' : 'none'} strokeWidth={r.kind === 'today' ? 2 : 0} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
