import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { CloudRain, FlaskConical, RefreshCw, SlidersHorizontal, Sprout } from 'lucide-react'
import { Badge, Button, EmptyState, ErrorState, KpiStat, PageHeader, Panel, Skeleton } from '../components/ui'
import { VillageWeatherCard } from '../components/weather/VillageWeatherCard'
import { AffectedBookingsPanel } from '../components/weather/AffectedBookingsPanel'
import { ConfirmConditionsDialog } from '../components/weather/ConfirmConditionsDialog'
import { RuleSettingsDialog } from '../components/weather/RuleSettingsDialog'
import { SimulationPanel } from '../components/weather/SimulationPanel'
import { STATUS_META, StatusChip } from '../components/weather/weatherShared'
import { useAsync } from '../hooks/useAsync'
import { useAuth } from '../services/auth'
import { getAffectedBookings, getWeatherBoard } from '../services/weather'
import { errorMessage } from '../utils/errors'

const ORDER = ['weather_scheduling_risk', 'field_readiness_confirmation_required', 'potential_sowing_window', 'ready_for_dispatch', 'waiting_for_threshold']

export default function WeatherPage() {
  const { isManager } = useAuth()
  const { data, loading, error, reload } = useAsync(() => getWeatherBoard(), [])
  const affected = useAsync(() => getAffectedBookings(), [])
  const [confirming, setConfirming] = useState(null)
  const [rulesOpen, setRulesOpen] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [filter, setFilter] = useState('all')

  const rows = data?.results || []
  const heavyMm = Number(data?.setting?.heavy_rain_mm ?? 25)
  const rule = data?.rule
  const counts = useMemo(() => Object.fromEntries(ORDER.map((k) => [k, rows.filter((r) => r.sowing_status === k).length])), [rows])
  const sorted = useMemo(() => [...rows].sort((a, b) => ORDER.indexOf(a.sowing_status) - ORDER.indexOf(b.sowing_status) || a.village.name.localeCompare(b.village.name)), [rows])
  const shown = filter === 'all' ? sorted : sorted.filter((r) => r.sowing_status === filter)
  const windowRows = sorted.filter((r) => ['potential_sowing_window', 'field_readiness_confirmation_required', 'ready_for_dispatch'].includes(r.sowing_status))
  const lastUpdate = rows.map((r) => r.fetched_at).filter(Boolean).sort().pop()

  const refresh = async () => {
    setRefreshing(true)
    try { await getWeatherBoard({ refresh: true }); await reload({ silent: true }); affected.reload({ silent: true }); toast.success('Weather refreshed') }
    catch (e) { toast.error(errorMessage(e)) } finally { setRefreshing(false) }
  }
  const changed = () => { reload({ silent: true }); affected.reload({ silent: true }) }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Monsoon intelligence" title="Weather and sowing windows"
        description="Village rainfall, forecast and readiness. A forecast can suggest a sowing window; only a manager confirming real field conditions releases machines."
        actions={isManager && (
          <>
            <Button variant="secondary" icon={<SlidersHorizontal className="h-4 w-4" />} onClick={() => setRulesOpen(true)}>Rules</Button>
            <Button variant="secondary" icon={<RefreshCw className={refreshing ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />} loading={false} onClick={refresh} disabled={refreshing}>Refresh now</Button>
          </>
        )} />

      {data?.any_simulated && (
        <div role="status" className="flex items-start gap-3 rounded-md border border-info-border bg-info-soft px-4 py-3 text-sm text-info">
          <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" />
          <p><strong>SIMULATED data in use.</strong> At least one village below is showing a demo override instead of real weather. Remove simulations in the panel at the bottom to return to real data.</p>
        </div>
      )}

      {error && <ErrorState message={error} onRetry={reload} />}
      {loading && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-72" />)}</div>}

      {data && (
        <>
          <Panel>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
              {ORDER.map((k) => (
                <button key={k} type="button" onClick={() => setFilter(filter === k ? 'all' : k)} aria-pressed={filter === k}
                  className={`rounded-md border p-3 text-left transition-colors ${filter === k ? 'border-forest bg-forest-50' : 'border-transparent hover:bg-stone-50'}`}>
                  <KpiStat label={STATUS_META[k].short} value={counts[k]} hint={k === 'weather_scheduling_risk' ? 'heavy rain soon' : undefined}
                    tone={k === 'weather_scheduling_risk' && counts[k] ? 'danger' : k === 'ready_for_dispatch' && counts[k] ? 'success' : undefined} />
                </button>
              ))}
            </div>
            <p className="mt-3 text-xs text-ink-muted">
              Rule: {rule ? `${rule.crop} - ${Number(rule.rainfall_threshold_mm)} mm over ${rule.accumulation_days} days` : 'no active rule'} (configurable business rule, not universal agricultural advice).
              Weather from Open-Meteo{lastUpdate ? `, last fetched ${new Date(lastUpdate).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}. Forecasts are estimates.
            </p>
          </Panel>

          <Panel caption={rule ? `${rule.crop} sowing window` : 'Sowing window'} title="Where a window may be opening">
            {windowRows.length === 0 ? (
              <EmptyState icon={Sprout} title="No village has reached the rainfall threshold" description="When a village's rainfall passes the rule, it appears here for a manager to confirm real field conditions." />
            ) : (
              <ul className="divide-y divide-stone-200/80">
                {windowRows.map((r) => (
                  <li key={r.village.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="font-medium">{r.village.name} <span className="ml-1 text-sm font-normal text-ink-muted tabular-nums">{Math.round(r.accumulated_mm)} / {Math.round(r.threshold_mm)} mm</span></p>
                      <p className="text-sm text-ink-muted">{r.sowing_status_reason}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2"><StatusChip status={r.sowing_status} />{isManager && <Button size="sm" onClick={() => setConfirming(r)}>Confirm field conditions</Button>}</div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {rows.length === 0 ? (
            <EmptyState icon={CloudRain} title="No villages yet" description="Add villages with a location to see weather here." />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {shown.map((r) => <VillageWeatherCard key={r.village.id} row={r} heavyMm={heavyMm} canConfirm={isManager} onConfirm={setConfirming} />)}
            </div>
          )}
          {filter !== 'all' && shown.length === 0 && <p className="text-sm text-ink-muted">No villages in this state. <button type="button" className="font-semibold text-forest underline" onClick={() => setFilter('all')}>Show all</button></p>}

          <AffectedBookingsPanel data={affected.data} loading={affected.loading} error={affected.error} onRetry={affected.reload} />
          {isManager && <SimulationPanel villages={rows} onChanged={changed} />}
        </>
      )}

      <ConfirmConditionsDialog row={confirming} crop={rule?.crop} onOpenChange={(o) => !o && setConfirming(null)} onSaved={changed} />
      <RuleSettingsDialog open={rulesOpen} onOpenChange={setRulesOpen} rule={rule} setting={data?.setting} onSaved={changed} />
    </div>
  )
}
