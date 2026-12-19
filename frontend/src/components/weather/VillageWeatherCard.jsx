import { CloudRain, Thermometer } from 'lucide-react'
import { Badge, Button } from '../ui'
import { WeatherSparkline } from './WeatherSparkline'
import { SourceBadge, STATUS_META, updatedText } from './weatherShared'
import { cn } from '../../utils/cn'

/** One village on the weather board: accumulation progress toward the rule threshold, 7+7 day rainfall, risk chips, status. */
export function VillageWeatherCard({ row, heavyMm, canConfirm, onConfirm }) {
  const meta = STATUS_META[row.sowing_status]
  const pct = row.progress_pct
  return (
    <article className={cn('flex flex-col rounded-md border bg-white p-4 shadow-sm', row.sowing_status === 'weather_scheduling_risk' ? 'border-danger-border' : 'border-stone-200')}
      aria-label={`${row.village.name} weather`}>
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate font-display text-base font-bold tracking-[-0.015em]">{row.village.name}</h3>
          <p className="mt-0.5 flex items-center gap-2 text-xs text-ink-muted">
            <span className="inline-flex items-center gap-1"><Thermometer className="h-3.5 w-3.5" />{row.current.temp_c != null ? `${Math.round(row.current.temp_c)} C` : '-'}</span>
            <span className="inline-flex items-center gap-1"><CloudRain className="h-3.5 w-3.5" />{row.current.precip_mm != null ? `${row.current.precip_mm} mm now` : '-'}</span>
          </p>
        </div>
        <SourceBadge source={row.source} />
      </header>

      <div className="mt-3">
        <div className="flex items-baseline justify-between text-sm">
          <span><span className="font-display text-2xl font-bold tabular-nums">{Math.round(row.accumulated_mm)}</span><span className="text-ink-muted"> / {Math.round(row.threshold_mm)} mm</span></span>
          <span className="text-xs text-ink-muted">last {row.rule.accumulation_days} days{row.rule.crop ? `, ${row.rule.crop}` : ''}</span>
        </div>
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-stone-200" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}
          aria-label={`Rainfall ${Math.round(row.accumulated_mm)} of ${Math.round(row.threshold_mm)} millimetres`}>
          <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${pct}%`, background: row.threshold_met ? '#2F6B3F' : '#729B50' }} />
        </div>
      </div>

      <div className="mt-3">
        <WeatherSparkline daily={row.daily.slice(-14)} heavyMm={heavyMm} />
        <p className="mt-1 text-xs text-ink-muted">Next 3 days {row.forecast_next3_mm} mm - next 7 days {row.forecast_next7_mm} mm (forecast)</p>
      </div>

      {row.risks.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">{row.risks.map((r) => <Badge key={r.key} tone={r.tone}>{r.label}</Badge>)}</div>
      )}

      <div className="mt-3 border-t border-stone-200/80 pt-3">
        <Badge tone={meta.tone} dot>{meta.label}</Badge>
        <p className="mt-1.5 text-sm text-ink-soft">{row.sowing_status_reason}</p>
        {row.readiness && (
          <p className="mt-1 text-xs text-ink-muted">Last manager check: {row.readiness.status === 'ready' ? 'ready' : 'not ready'} by {row.readiness.confirmed_by || 'manager'}{row.readiness.valid ? '' : ' (expired)'}</p>
        )}
        {row.error && row.source === 'stale' && <p className="mt-1 text-xs text-warning">Could not reach the weather service; showing earlier data.</p>}
        {!row.available && <p className="mt-1 text-xs text-ink-muted">{row.error}</p>}
      </div>

      <footer className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
        <span className="text-xs text-ink-faint">{updatedText(row)}</span>
        {canConfirm && (
          <Button size="sm" variant={row.threshold_met ? 'primary' : 'secondary'} onClick={() => onConfirm(row)}>Confirm field conditions</Button>
        )}
      </footer>
    </article>
  )
}
