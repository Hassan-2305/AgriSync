import { useMemo, useState } from 'react'
import { Fuel, Plus } from 'lucide-react'
import { Badge, Button, EmptyState, ErrorState, Field, Input, KpiStat, PageHeader, Pagination, Panel, Select, SkeletonRows, Table, TBody, Td, Th, THead, Tr } from '../components/ui'
import { AddFuelDialog } from '../components/fuel/AddFuelDialog'
import { ConsumptionChart, SpendByMachineChart } from '../components/fuel/FuelCharts'
import { FlaggedFills } from '../components/fuel/FlaggedFills'
import { useAsync } from '../hooks/useAsync'
import { listEquipment } from '../services/equipment'
import { fuelFlagged, fuelSummary, listFuelLogs } from '../services/fieldwork'
import { formatDateTime, formatINR, formatNumber } from '../utils/format'

const PAGE = 20

export default function FuelPage() {
  const [filters, setFilters] = useState({ date_from: '', date_to: '', equipment: '' })
  const [page, setPage] = useState(1)
  const [adding, setAdding] = useState(false)
  const params = useMemo(() => Object.fromEntries(Object.entries(filters).filter(([, v]) => v)), [filters])
  const key = JSON.stringify(params)

  const machines = useAsync(() => listEquipment(), [])
  const summary = useAsync(() => fuelSummary(params), [key])
  const flagged = useAsync(() => fuelFlagged(params), [key])
  const logs = useAsync(() => listFuelLogs({ ...params, page, page_size: PAGE }), [key, page])
  const reloadAll = () => { summary.reload({ silent: true }); flagged.reload({ silent: true }); logs.reload({ silent: true }) }
  const set = (k) => (e) => { setPage(1); setFilters((f) => ({ ...f, [k]: e.target.value })) }
  const totals = summary.data?.totals
  const rows = summary.data?.machines || []

  return (
    <>
      <PageHeader eyebrow="Field operations" title="Fuel log" description="Diesel filled against each machine and job. Consumption is measured from hour-meter readings; unusual fills are flagged for review, never judged."
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Add fill</Button>} />

      <Panel className="mb-6">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Machine"><Select value={filters.equipment} onChange={set('equipment')} placeholder="All machines" options={(machines.data || []).map((m) => ({ value: m.id, label: `${m.code} · ${m.name}` }))} /></Field>
          <Field label="From"><Input type="date" value={filters.date_from} onChange={set('date_from')} /></Field>
          <Field label="To"><Input type="date" value={filters.date_to} onChange={set('date_to')} /></Field>
        </div>
      </Panel>

      {summary.error ? <ErrorState message={summary.error} onRetry={summary.reload} /> : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Panel><KpiStat label="Diesel spend" loading={summary.loading} value={formatINR(totals?.spend)} hint={`${totals?.fills ?? 0} fills`} /></Panel>
            <Panel><KpiStat label="Litres" loading={summary.loading} value={formatNumber(totals?.litres)} hint="all machines" /></Panel>
            <Panel><KpiStat label="Fleet median" loading={summary.loading} value={summary.data?.fleet_median_litres_per_hour ? `${summary.data.fleet_median_litres_per_hour} L/h` : '-'} hint="litres per engine hour" /></Panel>
            <Panel><KpiStat label="For review" loading={summary.loading} value={totals?.flagged ?? 0} tone={totals?.flagged ? 'warning' : undefined} hint="fills tripping a rule" /></Panel>
          </div>

          <div className="mb-6 grid gap-6 lg:grid-cols-2">
            <Panel title="Spend by machine" caption="Diesel cost">
              {summary.loading ? <SkeletonRows rows={5} /> : <SpendByMachineChart machines={rows} />}
              <p className="mt-2 text-xs text-ink-muted"><span className="mr-1 inline-block h-2 w-2 rounded-full bg-harvest" aria-hidden />Gold = has fills flagged for review.</p>
            </Panel>
            <Panel title="Consumption" caption="Litres per engine hour">
              {summary.loading ? <SkeletonRows rows={5} /> : <ConsumptionChart machines={rows} median={summary.data?.fleet_median_litres_per_hour} />}
              <p className="mt-2 text-xs text-ink-muted">Litres in a fill divided by engine hours since the previous fill (assumes fill-to-full). An indicator, not proof.</p>
            </Panel>
          </div>
        </>
      )}

      <Panel title="Flagged for review" caption={`${flagged.data?.length ?? 0} fills`} className="mb-6">
        {flagged.error ? <ErrorState message={flagged.error} onRetry={flagged.reload} /> : flagged.loading ? <SkeletonRows rows={3} /> : (
          <FlaggedFills rows={flagged.data || []} rules={summary.data?.rules} onChanged={reloadAll} />
        )}
      </Panel>

      <Panel title="All fills" flush>
        {logs.error ? <ErrorState message={logs.error} onRetry={logs.reload} /> : logs.loading ? <div className="p-4"><SkeletonRows rows={6} /></div> : !logs.data?.results?.length ? (
          <EmptyState icon={Fuel} title="No fills recorded" description="Add a fill, or ask operators to log diesel from their phones." action={<Button onClick={() => setAdding(true)}>Add fill</Button>} />
        ) : (
          <>
            <div className="hidden md:block">
              <Table>
                <THead><tr><Th>When</Th><Th>Machine</Th><Th>Job</Th><Th align="right">Litres</Th><Th align="right">Rs / L</Th><Th align="right">Total</Th><Th align="right">Meter</Th><Th>Status</Th></tr></THead>
                <TBody>
                  {logs.data.results.map((l) => (
                    <Tr key={l.id}>
                      <Td>{formatDateTime(l.filled_at)}</Td><Td>{l.equipment_label}</Td><Td>{l.booking_reference || '-'}</Td>
                      <Td numeric>{formatNumber(l.litres)}</Td><Td numeric>{formatNumber(l.cost_per_litre)}</Td><Td numeric>{formatINR(l.total_cost)}</Td><Td numeric>{l.meter_reading ?? '-'}</Td>
                      <Td>{l.flags.length ? <Badge tone="warning" dot>For review</Badge> : l.review_status === 'cleared' ? <Badge tone="success">Looked into</Badge> : <span className="text-ink-muted">-</span>}</Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            </div>
            <ul className="divide-y divide-stone-200/80 md:hidden">
              {logs.data.results.map((l) => (
                <li key={l.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-2"><p className="font-display text-sm font-bold">{l.equipment_label}</p>{l.flags.length ? <Badge tone="warning" dot>For review</Badge> : null}</div>
                  <p className="num text-sm text-ink-soft">{formatNumber(l.litres)} L · {formatINR(l.total_cost)}{l.meter_reading != null ? ` · meter ${l.meter_reading}` : ''}</p>
                  <p className="text-xs text-ink-muted">{formatDateTime(l.filled_at)}{l.booking_reference ? ` · ${l.booking_reference}` : ''}</p>
                </li>
              ))}
            </ul>
            <div className="border-t border-stone-200/80 p-3"><Pagination page={page} count={logs.data.count} pageSize={PAGE} onPageChange={setPage} /></div>
          </>
        )}
      </Panel>

      <AddFuelDialog open={adding} onOpenChange={setAdding} machines={machines.data || []} onSaved={reloadAll} />
    </>
  )
}
