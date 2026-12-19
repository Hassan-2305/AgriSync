import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, Line, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CalendarRange, Sprout } from 'lucide-react'
import { EmptyState, ErrorState, Panel, SkeletonRows, Table, TBody, Td, Th, THead, Tr } from '../ui'
import { useAsync } from '../../hooks/useAsync'
import { getCropReport, getSeasonalReport, getServiceReport } from '../../services/analytics'
import { formatINR, formatNumber } from '../../utils/format'
import { DrilldownDrawer } from './DrilldownDrawer'
import { AXIS, ChartTooltip, ExportButton, Notes, PALETTE, reduceMotion } from './shared'

function ServiceDemand({ params, onDrill }) {
  const { data, loading, error, reload } = useAsync(() => getServiceReport(params), [JSON.stringify(params)])
  const rows = data?.rows || []
  return (
    <Panel caption="Click a bar for the bookings" title="Demand by service" action={<ExportButton report="services" params={params} label="CSV" />}>
      {error ? <ErrorState message={error} onRetry={reload} /> : loading && !data ? <SkeletonRows rows={4} /> : rows.length === 0 ? (
        <EmptyState icon={CalendarRange} title="No bookings requested in this period" description="Pick a wider range." />
      ) : (
        <div className="grid gap-5 lg:grid-cols-5">
          <div role="img" aria-label="Bookings requested per service" className="h-64 lg:col-span-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 16, left: 4, bottom: 16 }} barCategoryGap="24%">
                <CartesianGrid horizontal={false} stroke="#E4E1D5" strokeDasharray="3 5" />
                <XAxis type="number" allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} label={{ value: 'Bookings', position: 'insideBottom', offset: -8, fontSize: 11, fill: '#5C665F' }} />
                <YAxis type="category" dataKey="service" width={130} tick={AXIS} tickLine={false} axisLine={{ stroke: '#D2CEBF' }} />
                <Tooltip cursor={{ fill: '#F1EFE7' }} content={<ChartTooltip fmt={(v) => v} />} />
                <Bar dataKey="bookings" name="Requested" fill="#D6A354" radius={[0, 4, 4, 0]} maxBarSize={22} cursor="pointer" onClick={(d) => onDrill({ dimension: 'service', value: d.service_id, label: `${d.service} - bookings` })} isAnimationActive={!reduceMotion()} />
                <Bar dataKey="completed" name="Completed" fill="#173D2D" radius={[0, 4, 4, 0]} maxBarSize={22} cursor="pointer" onClick={(d) => onDrill({ dimension: 'service', value: d.service_id, label: `${d.service} - bookings` })} isAnimationActive={!reduceMotion()} />
                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <ul className="space-y-2 text-sm lg:col-span-2">
            {rows.map((r) => (
              <li key={r.service_id}><button type="button" onClick={() => onDrill({ dimension: 'service', value: r.service_id, label: `${r.service} - bookings` })}
                className="flex w-full items-center justify-between gap-3 rounded-md border border-stone-200 bg-white px-3 py-2 text-left transition-colors hover:border-forest-300 hover:bg-forest-50/50">
                <span className="min-w-0"><b className="block truncate">{r.service}</b><span className="text-xs text-ink-muted">{formatNumber(r.quantity)} {r.billing_unit}s booked</span></span>
                <span className="num text-right text-xs"><b className="block text-sm">{formatINR(r.revenue_invoiced)}</b>{r.avg_ticket ? `avg ${formatINR(r.avg_ticket)}` : 'not invoiced yet'}</span>
              </button></li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  )
}

function Seasonal({ params, onDrill }) {
  const { data, loading, error, reload } = useAsync(() => getSeasonalReport(params), [JSON.stringify(params)])
  const months = data?.months || []
  const total = months.reduce((n, m) => n + m.bookings, 0)
  const chart = useMemo(() => months.map((m) => ({ ...m, ...m.services })), [months])
  return (
    <Panel caption="By requested month, stacked by service. Click a month for its bookings" title="Seasonal demand" action={<ExportButton report="seasonal" params={params} label="CSV" />}>
      {error ? <ErrorState message={error} onRetry={reload} /> : loading && !data ? <SkeletonRows rows={4} /> : total === 0 ? (
        <EmptyState icon={CalendarRange} title="No demand recorded in this period" description="Pick the last 12 months to see a full season cycle." />
      ) : (
        <>
          <ul className="mb-4 flex flex-wrap gap-2">
            {data.seasons.map((s) => (
              <li key={s.label} className="rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-xs"><b className="font-display text-sm">{s.label}</b><br /><span className="num text-ink-soft">{s.bookings} bookings - {formatINR(s.revenue_invoiced)} invoiced</span></li>
            ))}
          </ul>
          <div role="img" aria-label="Bookings per month by service, with invoiced revenue as a line" className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chart} margin={{ top: 8, right: 8, left: -8, bottom: 0 }} barCategoryGap="22%">
                <CartesianGrid vertical={false} stroke="#E4E1D5" strokeDasharray="3 5" />
                <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#D2CEBF' }} interval={0} angle={-30} textAnchor="end" height={50} />
                <YAxis yAxisId="n" allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} label={{ value: 'Bookings', angle: -90, position: 'insideLeft', fontSize: 11, fill: '#5C665F', dx: 6 }} />
                <YAxis yAxisId="r" orientation="right" tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : v)} label={{ value: 'Invoiced (Rs)', angle: 90, position: 'insideRight', fontSize: 11, fill: '#5C665F', dx: -4 }} />
                <Tooltip cursor={{ fill: '#F1EFE7' }} content={<ChartTooltip fmt={(v, p) => (p.dataKey === 'revenue_invoiced' ? formatINR(v) : v)} title={(l, p) => `${l} - ${p?.[0]?.payload?.season_label ?? ''}`} />} />
                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
                {data.service_names.map((s, i) => (
                  <Bar key={s} yAxisId="n" stackId="svc" dataKey={s} name={s} fill={PALETTE[i % PALETTE.length]} maxBarSize={34} cursor="pointer"
                    onClick={(d) => onDrill({ dimension: 'month', value: d.month, label: `${d.label} - bookings` })} isAnimationActive={!reduceMotion()} />
                ))}
                <Line yAxisId="r" type="monotone" dataKey="revenue_invoiced" name="Invoiced revenue" stroke="#202923" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={!reduceMotion()} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
      {data && <div className="mt-4"><Notes items={data.notes} /></div>}
    </Panel>
  )
}

function Crops({ params, onDrill }) {
  const { data, loading, error, reload } = useAsync(() => getCropReport(params), [JSON.stringify(params)])
  const max = useMemo(() => Math.max(1, ...(data?.rows || []).flatMap((r) => Object.values(r.services))), [data])
  return (
    <Panel flush caption="Which service each crop uses (via the booking's saved field)" title="Crop-specific service usage" action={<div className="pr-1"><ExportButton report="crops" params={params} label="CSV" /></div>}>
      {error ? <ErrorState message={error} onRetry={reload} /> : loading && !data ? <div className="p-4"><SkeletonRows rows={4} /></div> : data.rows.length === 0 ? (
        <EmptyState icon={Sprout} title="No bookings in this period" description="Link bookings to saved fields with a crop to see this." />
      ) : (
        <>
          <p className="border-b border-stone-200/80 bg-stone-50/60 px-4 py-2.5 text-xs text-ink-soft sm:px-5">
            {data.coverage_pct === null ? 'No bookings' : `${data.coverage_pct}% of bookings are linked to a field with a crop`}; the rest are shown as "Not recorded".
          </p>
          <Table>
            <THead><tr><Th>Crop</Th><Th align="right">Bookings</Th>{data.services.map((s) => <Th key={s} align="right">{s}</Th>)}</tr></THead>
            <TBody>{data.rows.map((r) => (
              <Tr key={r.crop} onClick={r.crop === 'Not recorded' ? undefined : () => onDrill({ dimension: 'crop', value: r.crop, label: `${r.crop} - bookings` })}>
                <Td className="font-semibold">{r.crop}</Td><Td numeric className="font-bold">{r.total}</Td>
                {data.services.map((s) => {
                  const n = r.services[s] || 0
                  return <Td key={s} numeric style={n ? { background: `rgba(114,155,80,${0.12 + 0.5 * (n / max)})` } : undefined} className={n ? 'font-semibold' : 'text-ink-faint'}>{n || '-'}</Td>
                })}
              </Tr>
            ))}</TBody>
          </Table>
        </>
      )}
    </Panel>
  )
}

export function DemandTab({ params, seasonParams }) {
  const [drill, setDrill] = useState(null)
  return (
    <div className="space-y-5">
      <ServiceDemand params={params} onDrill={setDrill} />
      <Seasonal params={seasonParams} onDrill={setDrill} />
      <Crops params={params} onDrill={setDrill} />
      <DrilldownDrawer drill={drill} params={drill?.dimension === 'month' ? seasonParams : params} onClose={() => setDrill(null)} />
    </div>
  )
}
