import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { MapPinned } from 'lucide-react'
import { EmptyState, ErrorState, KpiStat, Panel, SkeletonRows, Table, TBody, Td, Th, THead, Tr } from '../ui'
import { useAsync } from '../../hooks/useAsync'
import { getVillageReport } from '../../services/analytics'
import { formatINR, formatNumber } from '../../utils/format'
import { cn } from '../../utils/cn'
import { DrilldownDrawer } from './DrilldownDrawer'
import { AXIS, ChartTooltip, ExportButton, Notes, Segmented, reduceMotion } from './shared'

const VIEWS = [
  { value: 'money', label: 'Revenue vs dues' },
  { value: 'bookings', label: 'Bookings' },
]

function VillageChart({ rows, view, onPick }) {
  const data = rows.slice(0, 10).map((r) => ({ id: r.village_id, name: r.village, invoiced: r.revenue_invoiced, outstanding: r.outstanding, overdue: r.overdue, bookings: r.bookings, completed: r.completed }))
  if (!data.length) return <EmptyState icon={MapPinned} title="No village activity" description="Bookings and invoices by village appear here." />
  const money = view === 'money'
  return (
    <div role="img" aria-label={money ? 'Invoiced revenue and outstanding dues by village, rupees' : 'Bookings by village'} className="h-80">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }} barGap={2} barCategoryGap="24%">
          <CartesianGrid vertical={false} stroke="#E4E1D5" strokeDasharray="3 5" />
          <XAxis dataKey="name" tick={AXIS} tickLine={false} axisLine={{ stroke: '#D2CEBF' }} interval={0} angle={-25} textAnchor="end" height={54} />
          <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} tickFormatter={money ? (v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : v) : undefined}
            label={{ value: money ? 'Rupees' : 'Bookings', angle: -90, position: 'insideLeft', fontSize: 11, fill: '#5C665F', dx: 6 }} />
          <Tooltip cursor={{ fill: '#F1EFE7' }} content={<ChartTooltip fmt={money ? formatINR : (v) => v} />} />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
          {money ? <>
            <Bar dataKey="invoiced" name="Invoiced in period" fill="#173D2D" radius={[3, 3, 0, 0]} maxBarSize={18} cursor="pointer" onClick={(d) => onPick(d)} isAnimationActive={!reduceMotion()} />
            <Bar dataKey="outstanding" name="Outstanding now" fill="#B4432F" radius={[3, 3, 0, 0]} maxBarSize={18} cursor="pointer" onClick={(d) => onPick(d)} isAnimationActive={!reduceMotion()} />
          </> : <>
            <Bar dataKey="bookings" name="Bookings" fill="#D6A354" radius={[3, 3, 0, 0]} maxBarSize={18} cursor="pointer" onClick={(d) => onPick(d)} isAnimationActive={!reduceMotion()} />
            <Bar dataKey="completed" name="Completed" fill="#173D2D" radius={[3, 3, 0, 0]} maxBarSize={18} cursor="pointer" onClick={(d) => onPick(d)} isAnimationActive={!reduceMotion()} />
          </>}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function VillagesTab({ params }) {
  const [view, setView] = useState('money')
  const [sort, setSort] = useState({ key: 'revenue_invoiced', dir: 'desc' })
  const [drill, setDrill] = useState(null)
  const { data, loading, error, reload } = useAsync(() => getVillageReport(params), [JSON.stringify(params)])
  const rows = useMemo(() => {
    const dir = sort.dir === 'asc' ? 1 : -1
    return [...(data?.rows || [])].sort((a, b) => (typeof a[sort.key] === 'string' ? dir * a[sort.key].localeCompare(b[sort.key]) : dir * (a[sort.key] - b[sort.key])))
  }, [data, sort])
  const onSort = (key) => setSort((s) => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }))
  const open = (v) => setDrill({ dimension: 'village', value: v.village_id ?? v.id, label: `${v.village ?? v.name} - bookings` })
  const t = data?.totals
  if (error) return <Panel><ErrorState message={error} onRetry={reload} /></Panel>
  return (
    <div className="space-y-5">
      <div className="flex justify-end"><ExportButton report="villages" params={params} /></div>
      <section aria-label="Village totals" className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 shadow-sm lg:grid-cols-4">
        {[
          { label: 'Bookings (by requested date)', value: t && formatNumber(t.bookings) },
          { label: 'Invoiced in period', value: t && formatINR(t.revenue_invoiced) },
          { label: 'Cash received in period', value: t && formatINR(t.cash_collected) },
          { label: 'Outstanding dues now', value: t && formatINR(t.outstanding), hint: t && `${formatINR(t.overdue)} past due date`, tone: t?.overdue > 0 ? 'danger' : undefined },
        ].map((k) => <div key={k.label} className="bg-white p-4 sm:p-5"><KpiStat {...k} loading={loading && !data} /></div>)}
      </section>
      {loading && !data ? <Panel><SkeletonRows rows={6} /></Panel> : (
        <>
          <Panel caption="Top 10 villages. Click a bar to see the bookings behind it" title="Where the work and the money are" action={<Segmented label="Chart" options={VIEWS} value={view} onChange={setView} />}>
            <VillageChart rows={data.rows} view={view} onPick={open} />
          </Panel>
          <Panel flush caption="Click a village for its bookings" title="Villages">
            {rows.length === 0 ? <EmptyState icon={MapPinned} title="No village activity in this period" description="Pick a wider range." /> : (
              <>
                <div className="hidden md:block">
                  <Table>
                    <THead><tr>
                      <Th sortKey="village" sort={sort} onSort={onSort}>Village</Th>
                      {[['bookings', 'Bookings'], ['completed', 'Done'], ['acres', 'Acres'], ['revenue_invoiced', 'Invoiced'], ['cash_collected', 'Cash in'], ['outstanding', 'Owed now'], ['overdue', 'Past due']].map(([k, l]) => <Th key={k} sortKey={k} sort={sort} onSort={onSort} align="right">{l}</Th>)}
                    </tr></THead>
                    <TBody>{rows.map((r) => (
                      <Tr key={r.village_id} onClick={() => open(r)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && open(r)}>
                        <Td><p className="font-semibold">{r.village}</p><p className="text-xs text-ink-muted">{r.farmers} active farmers</p></Td>
                        <Td numeric>{r.bookings}</Td><Td numeric>{r.completed}</Td><Td numeric>{formatNumber(r.acres)}</Td>
                        <Td numeric>{formatINR(r.revenue_invoiced)}</Td><Td numeric>{formatINR(r.cash_collected)}</Td>
                        <Td numeric className={cn(r.outstanding > 0 && 'font-semibold')}>{formatINR(r.outstanding)}</Td>
                        <Td numeric className={cn(r.overdue > 0 && 'font-semibold text-danger')}>{formatINR(r.overdue)}</Td>
                      </Tr>
                    ))}</TBody>
                  </Table>
                </div>
                <ul className="space-y-3 p-4 md:hidden">{rows.map((r) => (
                  <li key={r.village_id}><button type="button" onClick={() => open(r)} className="w-full rounded-md border border-stone-200 bg-white p-4 text-left shadow-sm">
                    <div className="flex items-center justify-between"><p className="font-display font-bold">{r.village}</p><p className="num text-xs text-ink-muted">{r.bookings} bookings</p></div>
                    <dl className="mt-2 grid grid-cols-3 gap-2 text-xs"><div><dt className="text-ink-muted">Invoiced</dt><dd className="num font-semibold">{formatINR(r.revenue_invoiced)}</dd></div>
                      <div><dt className="text-ink-muted">Owed now</dt><dd className="num font-semibold">{formatINR(r.outstanding)}</dd></div>
                      <div><dt className="text-ink-muted">Past due</dt><dd className={cn('num font-semibold', r.overdue > 0 && 'text-danger')}>{formatINR(r.overdue)}</dd></div></dl>
                  </button></li>
                ))}</ul>
              </>
            )}
          </Panel>
          <Notes items={data.notes} />
        </>
      )}
      <DrilldownDrawer drill={drill} params={params} onClose={() => setDrill(null)} />
    </div>
  )
}
