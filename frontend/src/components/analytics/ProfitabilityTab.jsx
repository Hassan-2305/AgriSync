import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertTriangle, Gauge, TrendingDown, Tractor } from 'lucide-react'
import { Badge, EmptyState, ErrorState, KpiStat, Panel, Select, SkeletonRows, Table, TBody, Td, Th, THead, Tr } from '../ui'
import { useAsync } from '../../hooks/useAsync'
import { EQUIPMENT_CATEGORIES } from '../../utils/constants'
import { getProfitability } from '../../services/analytics'
import { formatINR, formatNumber } from '../../utils/format'
import { cn } from '../../utils/cn'
import { AXIS, ChartTooltip, ExportButton, Notes, Segmented, hoursText, pctText, reduceMotion } from './shared'

const FLAGS = {
  underutilised: { label: 'Underutilised', tone: 'warning' },
  high_cost_per_hour: { label: 'High cost / hour', tone: 'danger' },
  negative_contribution: { label: 'Costs exceed revenue', tone: 'danger' },
}
const METRICS = [
  { value: 'operating_contribution', label: 'Contribution', fmt: formatINR, unit: 'Rs' },
  { value: 'revenue_invoiced', label: 'Revenue', fmt: formatINR, unit: 'Rs' },
  { value: 'utilisation_pct', label: 'Utilisation', fmt: (v) => `${v}%`, unit: '%' },
  { value: 'cost_per_hour', label: 'Cost per hour', fmt: (v) => `${formatINR(v)}/h`, unit: 'Rs per operating hour' },
]
const COLS = [
  { key: 'operating_hours', label: 'Hours', fmt: (v) => formatNumber(v), num: true },
  { key: 'revenue_invoiced', label: 'Invoiced', fmt: formatINR, num: true },
  { key: 'revenue_collected', label: 'Cash share', fmt: formatINR, num: true },
  { key: 'fuel_cost', label: 'Fuel', fmt: formatINR, num: true },
  { key: 'maintenance_cost', label: 'Maint.', fmt: formatINR, num: true },
  { key: 'operator_cost', label: 'Operator', fmt: formatINR, num: true },
  { key: 'operating_contribution', label: 'Contribution', fmt: formatINR, num: true, strong: true },
  { key: 'cost_per_hour', label: 'Cost/h', fmt: (v) => (v === null ? '-' : formatINR(v)), num: true },
  { key: 'utilisation_pct', label: 'Utilis.', fmt: pctText, num: true },
]

function Flags({ flags }) {
  if (!flags.length) return null
  return <span className="flex flex-wrap gap-1">{flags.map((f) => <Badge key={f} tone={FLAGS[f]?.tone}>{FLAGS[f]?.label ?? f}</Badge>)}</span>
}

function MachineBars({ rows, metric, thresholds }) {
  const m = METRICS.find((x) => x.value === metric)
  const data = useMemo(() => rows.filter((r) => r[metric] !== null && r[metric] !== undefined && (metric === 'utilisation_pct' || r.jobs > 0 || r.total_operating_cost > 0))
    .map((r) => ({ name: r.code, full: `${r.code} ${r.name}`, value: Number(r[metric]), flags: r.flags }))
    .sort((a, b) => b.value - a.value).slice(0, 14), [rows, metric])
  if (!data.length) return <EmptyState icon={Tractor} title="Nothing to compare yet" description="Complete and invoice a job in this period to see machines ranked." />
  return (
    <div role="img" aria-label={`${m.label} by machine, ${m.unit}`} style={{ height: Math.max(220, data.length * 30 + 40) }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 24, left: 4, bottom: 16 }} barCategoryGap="22%">
          <CartesianGrid horizontal={false} stroke="#E4E1D5" strokeDasharray="3 5" />
          <XAxis type="number" tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v) => (metric === 'utilisation_pct' ? `${v}%` : v >= 1000 || v <= -1000 ? `${Math.round(v / 1000)}k` : v)}
            label={{ value: m.unit, position: 'insideBottom', offset: -8, fontSize: 11, fill: '#5C665F' }} />
          <YAxis type="category" dataKey="name" width={58} tick={AXIS} tickLine={false} axisLine={{ stroke: '#D2CEBF' }} />
          {metric === 'utilisation_pct' && <ReferenceLine x={thresholds.underutilised_below_pct} stroke="#B4432F" strokeDasharray="4 4" label={{ value: 'low', fontSize: 10, fill: '#B4432F', position: 'top' }} />}
          <Tooltip cursor={{ fill: '#F1EFE7' }} content={<ChartTooltip fmt={(v) => m.fmt(v)} title={(l, p) => p?.[0]?.payload?.full ?? l} />} />
          <Bar dataKey="value" name={m.label} radius={[0, 4, 4, 0]} maxBarSize={20} isAnimationActive={!reduceMotion()} animationDuration={500}>
            {data.map((d) => <Cell key={d.name} fill={d.value < 0 || (metric === 'cost_per_hour' && d.flags.includes('high_cost_per_hour')) ? '#B4432F' : metric === 'utilisation_pct' && d.flags.includes('underutilised') ? '#D6A354' : '#173D2D'} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

function RevenueVsCost({ rows }) {
  const data = rows.filter((r) => r.jobs > 0 || r.total_operating_cost > 0).sort((a, b) => b.revenue_invoiced - a.revenue_invoiced).slice(0, 10)
    .map((r) => ({ name: r.code, full: `${r.code} ${r.name}`, revenue: r.revenue_invoiced, collected: r.revenue_collected, cost: r.total_operating_cost }))
  if (!data.length) return <EmptyState icon={Gauge} title="No revenue or cost recorded" description="Revenue, fuel, maintenance and operator cost per machine appear once jobs are completed." />
  return (
    <div role="img" aria-label="Invoiced revenue, cash collected and operating cost for the ten highest-revenue machines, in rupees" className="h-80">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }} barGap={2} barCategoryGap="24%">
          <CartesianGrid vertical={false} stroke="#E4E1D5" strokeDasharray="3 5" />
          <XAxis dataKey="name" tick={AXIS} tickLine={false} axisLine={{ stroke: '#D2CEBF' }} interval={0} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : v)} label={{ value: 'Rupees', angle: -90, position: 'insideLeft', fontSize: 11, fill: '#5C665F', dx: 6 }} />
          <Tooltip cursor={{ fill: '#F1EFE7' }} content={<ChartTooltip fmt={formatINR} title={(l, p) => p?.[0]?.payload?.full ?? l} />} />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="revenue" name="Invoiced" fill="#173D2D" radius={[3, 3, 0, 0]} maxBarSize={16} isAnimationActive={!reduceMotion()} />
          <Bar dataKey="collected" name="Cash collected (share)" fill="#729B50" radius={[3, 3, 0, 0]} maxBarSize={16} isAnimationActive={!reduceMotion()} />
          <Bar dataKey="cost" name="Operating cost" fill="#D6A354" radius={[3, 3, 0, 0]} maxBarSize={16} isAnimationActive={!reduceMotion()} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

function MachineCard({ r }) {
  const neg = r.operating_contribution < 0
  return (
    <li className="rounded-md border border-stone-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><p className="font-display text-sm font-bold">#{r.rank} {r.code}</p><p className="truncate text-xs text-ink-muted">{r.name}</p></div>
        <div className="text-right"><p className="micro-label">Contribution</p><p className={cn('font-kpi text-lg', neg && 'text-danger')}>{formatINR(r.operating_contribution)}</p></div>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-x-3 gap-y-2 text-xs">
        {[['Invoiced', formatINR(r.revenue_invoiced)], ['Cash share', formatINR(r.revenue_collected)], ['Hours', formatNumber(r.operating_hours)],
          ['Fuel', formatINR(r.fuel_cost)], ['Maint.', formatINR(r.maintenance_cost)], ['Operator', formatINR(r.operator_cost)],
          ['Utilis.', pctText(r.utilisation_pct)], ['Idle', hoursText(r.idle_hours)], ['Cost/h', r.cost_per_hour === null ? '-' : formatINR(r.cost_per_hour)]].map(([k, v]) => (
          <div key={k}><dt className="text-ink-muted">{k}</dt><dd className="num font-semibold text-ink">{v}</dd></div>
        ))}
      </dl>
      {r.flags.length > 0 && <div className="mt-3"><Flags flags={r.flags} /></div>}
    </li>
  )
}

export function ProfitabilityTab({ params }) {
  const [category, setCategory] = useState('')
  const [metric, setMetric] = useState('operating_contribution')
  const [sort, setSort] = useState({ key: 'operating_contribution', dir: 'desc' })
  const q = { ...params, category: category || undefined }
  const { data, loading, error, reload } = useAsync(() => getProfitability(q), [JSON.stringify(q)])
  const rows = useMemo(() => {
    const list = [...(data?.rows || [])]
    const dir = sort.dir === 'asc' ? 1 : -1
    return list.sort((a, b) => {
      const x = a[sort.key], y = b[sort.key]
      if (x === null || x === undefined) return 1
      if (y === null || y === undefined) return -1
      return typeof x === 'string' ? dir * x.localeCompare(y) : dir * (x - y)
    })
  }, [data, sort])
  const onSort = (key) => setSort((s) => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }))
  const t = data?.totals
  const underused = (data?.rows || []).filter((r) => r.flags.includes('underutilised'))
  const costly = (data?.rows || []).filter((r) => r.flags.includes('high_cost_per_hour'))

  if (error) return <Panel><ErrorState message={error} onRetry={reload} /></Panel>
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="text-xs font-semibold text-ink-soft">Machine type
          <Select className="mt-1 h-9 w-52" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="All machines" options={Object.entries(EQUIPMENT_CATEGORIES).map(([value, label]) => ({ value, label }))} />
        </label>
        <ExportButton report="profitability" params={q} />
      </div>

      <section aria-label="Fleet totals" className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 shadow-sm lg:grid-cols-5">
        {[
          { label: 'Invoiced revenue', value: t && formatINR(t.revenue_invoiced), hint: t && `${t.jobs} completed job(s)` },
          { label: 'Cash collected', value: t && formatINR(t.revenue_collected), hint: 'On those invoices, so far' },
          { label: 'Fuel + maint. + operators', value: t && formatINR(t.fuel_cost + t.maintenance_cost + t.operator_cost), hint: t && `Fuel ${formatINR(t.fuel_cost)}` },
          { label: 'Operating contribution', value: t && formatINR(t.operating_contribution), hint: 'Not accounting profit', tone: t && t.operating_contribution < 0 ? 'danger' : undefined },
          { label: 'Fleet utilisation', value: t && pctText(t.utilisation_pct), hint: t && `${hoursText(t.reserved_hours)} of ${hoursText(t.available_hours)}` },
        ].map((k) => <div key={k.label} className="bg-white p-4 sm:p-5"><KpiStat {...k} loading={loading && !data} /></div>)}
      </section>

      {t?.unattributed?.jobs > 0 && (
        <p role="note" className="rounded-md border border-warning-border bg-warning-soft/70 px-4 py-2.5 text-xs text-ink-soft">
          <b>{t.unattributed.jobs} completed job(s)</b> ({formatINR(t.unattributed.revenue_invoiced)} invoiced) have no machine on record, so they are counted in the totals but in no machine row.
        </p>
      )}

      {loading && !data ? <Panel><SkeletonRows rows={6} /></Panel> : (
        <>
          {(underused.length > 0 || costly.length > 0) && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {underused.length > 0 && (
                <Panel className="border-warning-border bg-warning-soft/40" caption={`Below ${data.thresholds.underutilised_below_pct}% utilisation`} title="Underutilised machines">
                  <ul className="space-y-1.5 text-sm">{underused.slice(0, 6).map((r) => <li key={r.id} className="flex justify-between gap-3"><span className="min-w-0 truncate"><b>{r.code}</b> {r.name}</span><span className="num text-ink-soft">{pctText(r.utilisation_pct)} - {hoursText(r.idle_hours)} idle</span></li>)}</ul>
                  {underused.length > 6 && <p className="mt-2 text-xs text-ink-muted">and {underused.length - 6} more (see the table)</p>}
                </Panel>
              )}
              {costly.length > 0 && (
                <Panel className="border-danger-border bg-danger-soft/40" caption={`More than ${data.thresholds.high_cost_factor}x its peers' median`} title="Unusually high cost per hour">
                  <ul className="space-y-1.5 text-sm">{costly.map((r) => <li key={r.id} className="flex justify-between gap-3"><span className="min-w-0 truncate"><b>{r.code}</b> {r.name}</span><span className="num text-ink-soft">{formatINR(r.cost_per_hour)}/h vs {formatINR(r.cost_per_hour_benchmark)}/h</span></li>)}</ul>
                </Panel>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Panel caption="Top 14 machines" title="Machine ranking" action={<Segmented label="Metric" options={METRICS} value={metric} onChange={setMetric} />}>
              <MachineBars rows={data.rows} metric={metric} thresholds={data.thresholds} />
            </Panel>
            <Panel caption="Ten highest-revenue machines" title="Revenue vs operating cost"><RevenueVsCost rows={data.rows} /></Panel>
          </div>

          <Panel flush caption="Click a column to sort" title="All machines">
            {data.rows.length === 0 ? <EmptyState icon={Tractor} title="No machines" description="Add equipment first." /> : (
              <>
                <div className="hidden md:block">
                  <Table>
                    <THead><tr>
                      <Th sortKey="rank" sort={sort} onSort={onSort}>Machine</Th>
                      <Th sortKey="jobs" sort={sort} onSort={onSort} align="right">Jobs</Th>
                      {COLS.map((c) => <Th key={c.key} sortKey={c.key} sort={sort} onSort={onSort} align="right">{c.label}</Th>)}
                      <Th>Flags</Th>
                    </tr></THead>
                    <TBody>
                      {rows.map((r) => (
                        <Tr key={r.id} className={cn(r.flags.includes('negative_contribution') && 'bg-danger-soft/30')}>
                          <Td><p className="font-semibold">{r.code}</p><p className="max-w-[12rem] truncate text-xs text-ink-muted">{r.name}</p></Td>
                          <Td numeric>{r.jobs}</Td>
                          {COLS.map((c) => <Td key={c.key} numeric className={cn(c.strong && 'font-bold', c.key === 'operating_contribution' && r[c.key] < 0 && 'text-danger')}>{c.fmt(r[c.key])}</Td>)}
                          <Td><Flags flags={r.flags} /></Td>
                        </Tr>
                      ))}
                    </TBody>
                  </Table>
                </div>
                <ul className="space-y-3 p-4 md:hidden">{rows.map((r) => <MachineCard key={r.id} r={r} />)}</ul>
                <p className="border-t border-stone-200/80 px-4 py-3 text-xs text-ink-muted"><TrendingDown className="mr-1 inline h-3.5 w-3.5" aria-hidden />A job on several machines is split by reserved machine-hours; jobs and acres are counted in full on each machine that worked them.</p>
              </>
            )}
          </Panel>
          <Notes title="Method and limits (read before acting on these numbers)" items={data.method} tone="warning" />
          <p className="flex items-center gap-1.5 text-xs font-semibold text-warning"><AlertTriangle className="h-3.5 w-3.5" aria-hidden />{data.disclaimer}</p>
        </>
      )}
    </div>
  )
}
