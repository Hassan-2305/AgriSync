import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Clock3, Wrench } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Badge, EmptyState, ErrorState, KpiStat, Panel, SkeletonRows, Table, TBody, Td, Th, THead, Tr } from '../ui'
import { useAsync } from '../../hooks/useAsync'
import { getDowntime, getServiceLevels } from '../../services/analytics'
import { formatDateTime, formatINR } from '../../utils/format'
import { AXIS, ChartTooltip, ExportButton, Notes, hoursText, pctText, reduceMotion } from './shared'

const days = (h) => (h === null || h === undefined ? '-' : h >= 48 ? `${(h / 24).toFixed(1)} d` : `${h} h`)

export function ServiceLevelTab({ params }) {
  const { data, loading, error, reload } = useAsync(() => getServiceLevels(params), [JSON.stringify(params)])
  if (error) return <Panel><ErrorState message={error} onRetry={reload} /></Panel>
  if (loading && !data) return <Panel><SkeletonRows rows={6} /></Panel>
  const w = data.waiting, o = data.on_time
  return (
    <div className="space-y-5">
      <div className="flex justify-end"><ExportButton report="service-levels" params={params} /></div>
      <section aria-label="Service level summary" className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 shadow-sm lg:grid-cols-4">
        {[
          { label: 'Average wait to start', value: days(w.avg_hours), hint: w.count ? `${w.count} job(s) with a start` : 'No started jobs in range' },
          { label: 'Median / 90th percentile', value: w.count ? `${days(w.median_hours)} / ${days(w.p90_hours)}` : '-', hint: '9 in 10 farmers waited less than the second figure' },
          { label: 'On-time completion', value: pctText(o.on_time_pct), hint: `${o.on_time} on time, ${o.late} late${o.unmeasurable ? `, ${o.unmeasurable} unmeasurable` : ''}`, tone: o.on_time_pct !== null && o.on_time_pct < 80 ? 'warning' : undefined },
          { label: 'Waiting right now', value: w.pending_now, hint: 'Pending bookings not yet scheduled' },
        ].map((k) => <div key={k.label} className="bg-white p-4 sm:p-5"><KpiStat {...k} /></div>)}
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel caption="Created to job start" title="How long farmers wait">
          {w.count === 0 ? <EmptyState icon={Clock3} title="No jobs started in this period" description="Waiting times appear once bookings are scheduled or started." /> : (
            <div role="img" aria-label="Number of bookings by waiting time" className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={w.histogram} margin={{ top: 8, right: 8, left: -16, bottom: 0 }} barCategoryGap="26%">
                  <CartesianGrid vertical={false} stroke="#E4E1D5" strokeDasharray="3 5" />
                  <XAxis dataKey="bucket" tick={AXIS} tickLine={false} axisLine={{ stroke: '#D2CEBF' }} interval={0} />
                  <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} label={{ value: 'Bookings', angle: -90, position: 'insideLeft', fontSize: 11, fill: '#5C665F', dx: 8 }} />
                  <Tooltip cursor={{ fill: '#F1EFE7' }} content={<ChartTooltip fmt={(v) => `${v} booking(s)`} />} />
                  <Bar dataKey="count" name="Bookings" radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={!reduceMotion()}>
                    {w.histogram.map((h, i) => <Cell key={h.bucket} fill={i >= 3 ? '#B4432F' : i === 2 ? '#D6A354' : '#173D2D'} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>
        <Panel flush caption="Wait and punctuality" title="By service">
          <Table>
            <THead><tr><Th>Service</Th><Th align="right">Avg wait</Th><Th align="right">P90</Th><Th align="right">On time</Th></tr></THead>
            <TBody>{(() => {
              const names = [...new Set([...w.by_service.map((x) => x.service), ...o.by_service.map((x) => x.service)])].sort()
              if (!names.length) return <Tr><Td colSpan={4} className="py-8 text-center text-ink-muted">Nothing to show for this period.</Td></Tr>
              return names.map((n) => {
                const a = w.by_service.find((x) => x.service === n), b = o.by_service.find((x) => x.service === n)
                return <Tr key={n}><Td className="font-semibold">{n}</Td><Td numeric>{days(a?.avg_hours)}</Td><Td numeric>{days(a?.p90_hours)}</Td>
                  <Td numeric>{b ? `${pctText(b.on_time_pct)} (${b.on_time}/${b.on_time + b.late})` : '-'}</Td></Tr>
              })
            })()}</TBody>
          </Table>
        </Panel>
      </div>
      {o.late_jobs.length > 0 && (
        <Panel flush caption={`${o.late} job(s) finished late`} title="Late jobs and why">
          <ul className="divide-y divide-stone-200/80">{o.late_jobs.map((j) => (
            <li key={j.booking_id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm sm:px-5">
              <span><Link to={`/bookings?booking=${j.booking_id}`} className="font-semibold text-forest-500 hover:underline">{j.reference}</Link> - {j.farmer}, {j.village} - {j.service}</span>
              <span className="text-xs text-ink-soft">{j.reasons.join('; ')} ({formatDateTime(j.completed_at)})</span>
            </li>
          ))}</ul>
        </Panel>
      )}
      <Notes items={data.notes} />
    </div>
  )
}

export function DowntimeTab({ params }) {
  const { data, loading, error, reload } = useAsync(() => getDowntime(params), [JSON.stringify(params)])
  if (error) return <Panel><ErrorState message={error} onRetry={reload} /></Panel>
  if (loading && !data) return <Panel><SkeletonRows rows={6} /></Panel>
  const rows = data.rows
  const active = rows.filter((r) => r.downtime_hours > 0 || r.work_orders > 0)
  const chart = active.slice(0, 12).map((r) => ({ name: r.code, full: `${r.code} ${r.name}`, downtime: Number(r.downtime_hours), orders: r.work_orders }))
  return (
    <div className="space-y-5">
      <div className="flex justify-end"><ExportButton report="downtime" params={params} /></div>
      <section aria-label="Downtime summary" className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 shadow-sm">
        {[{ label: 'Breakdown incidents', value: data.totals.incidents }, { label: 'Machine-hours down', value: hoursText(data.totals.downtime_hours) }, { label: 'Work orders opened', value: data.totals.work_orders }]
          .map((k) => <div key={k.label} className="bg-white p-4 sm:p-5"><KpiStat {...k} /></div>)}
      </section>
      <Panel caption="Hours in breakdown or repair, overlaps counted once" title="Equipment downtime">
        {chart.length === 0 ? <EmptyState icon={Wrench} title="No downtime in this period" description="Breakdowns and repair work orders will show here." /> : (
          <div role="img" aria-label="Downtime hours per machine" style={{ height: Math.max(200, chart.length * 30 + 40) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} layout="vertical" margin={{ top: 4, right: 24, left: 4, bottom: 16 }} barCategoryGap="24%">
                <CartesianGrid horizontal={false} stroke="#E4E1D5" strokeDasharray="3 5" />
                <XAxis type="number" tick={AXIS} tickLine={false} axisLine={false} label={{ value: 'Hours down', position: 'insideBottom', offset: -8, fontSize: 11, fill: '#5C665F' }} />
                <YAxis type="category" dataKey="name" width={58} tick={AXIS} tickLine={false} axisLine={{ stroke: '#D2CEBF' }} />
                <Tooltip cursor={{ fill: '#F1EFE7' }} content={<ChartTooltip fmt={(v) => `${v} h`} title={(l, p) => p?.[0]?.payload?.full ?? l} />} />
                <Bar dataKey="downtime" name="Downtime" fill="#B4432F" radius={[0, 4, 4, 0]} maxBarSize={20} isAnimationActive={!reduceMotion()} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Panel>
      <Panel flush caption="Maintenance frequency in the period" title="Machine reliability">
        <div className="hidden md:block">
          <Table>
            <THead><tr><Th>Machine</Th><Th align="right">Incidents</Th><Th align="right">Hours down</Th><Th align="right">% of calendar time</Th><Th align="right">Work orders</Th><Th align="right">Preventive / breakdown</Th><Th align="right">Cost</Th></tr></THead>
            <TBody>{rows.map((r) => (
              <Tr key={r.id}><Td><b>{r.code}</b> <span className="text-xs text-ink-muted">{r.name}</span></Td><Td numeric>{r.incidents}</Td><Td numeric>{r.downtime_hours}</Td><Td numeric>{pctText(r.downtime_pct)}</Td>
                <Td numeric>{r.work_orders}</Td><Td numeric>{r.preventive_orders} / {r.breakdown_orders}</Td><Td numeric>{formatINR(r.maintenance_cost)}</Td></Tr>
            ))}</TBody>
          </Table>
        </div>
        <ul className="space-y-2 p-4 md:hidden">{rows.filter((r) => r.work_orders || r.incidents || r.downtime_hours > 0).map((r) => (
          <li key={r.id} className="rounded-md border border-stone-200 bg-white p-3.5 text-sm"><div className="flex justify-between"><b>{r.code}</b><Badge tone={r.downtime_hours > 0 ? 'danger' : 'neutral'}>{r.downtime_hours} h down</Badge></div>
            <p className="mt-1 text-xs text-ink-muted">{r.incidents} incident(s), {r.work_orders} work order(s), cost {formatINR(r.maintenance_cost)}</p></li>
        ))}</ul>
      </Panel>
      <Notes items={data.notes} />
    </div>
  )
}
