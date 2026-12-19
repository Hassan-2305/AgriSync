import { Link } from 'react-router-dom'
import { CalendarClock, ShieldCheck } from 'lucide-react'
import { Badge, EmptyState, ErrorState, Panel, SkeletonRows } from '../ui'
import { formatDate, formatDateTime } from '../../utils/format'

/** Scheduled jobs at risk from rain or a not-ready village. Recommendations only: nothing is rescheduled automatically. */
export function AffectedBookingsPanel({ data, loading, error, onRetry }) {
  return (
    <Panel caption="Recommendations" title="Jobs affected by weather"
      action={data && data.results.length > 0 && <Badge tone="warning">{data.results.length} at risk</Badge>}>
      {loading && <SkeletonRows rows={3} />}
      {error && <ErrorState message={error} onRetry={onRetry} />}
      {data && data.results.length === 0 && (
        <EmptyState icon={ShieldCheck} title="No scheduled jobs are affected" description="No scheduled job falls on a forecast heavy-rain day or in a village marked not ready." />
      )}
      {data && data.results.length > 0 && (
        <>
          <ul className="divide-y divide-stone-200/80">
            {data.results.map((r) => (
              <li key={r.booking_id} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">{r.reference} - {r.service}</p>
                  <div className="flex items-center gap-1.5">{r.simulated && <Badge tone="info">SIMULATED</Badge>}{r.weather_source === 'stale' && <Badge tone="warning">STALE</Badge>}</div>
                </div>
                <p className="text-sm text-ink-muted">{r.farmer}, {r.village} - planned {formatDateTime(r.scheduled_start)}</p>
                {r.reasons.map((x) => <p key={x} className="mt-1 text-sm text-danger">{x}</p>)}
                <p className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
                  <CalendarClock className="h-4 w-4 text-ink-muted" aria-hidden />
                  {r.suggested_dates.length ? (
                    <>
                      <span className="text-ink-muted">Drier days to consider:</span>
                      {r.suggested_dates.map((d) => <Badge key={d.date} tone="success">{formatDate(d.date)}{d.precip_mm != null ? ` - ${d.precip_mm} mm` : ''}</Badge>)}
                    </>
                  ) : <span className="text-ink-muted">No dry day in the forecast window yet.</span>}
                </p>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-ink-muted">{data.note} <Link to="/scheduling" className="font-semibold text-forest hover:underline">Open the schedule</Link> to change a job.</p>
        </>
      )}
    </Panel>
  )
}
