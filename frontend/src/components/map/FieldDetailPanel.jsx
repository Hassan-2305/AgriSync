import { PencilRuler, Sprout, TriangleAlert, User } from 'lucide-react'
import { Badge, Button, ErrorState, Skeleton, StatusBadge } from '../ui'
import { FieldMiniMap } from './FieldMiniMap'
import { ESTIMATE_LABEL } from './mapShared'
import { useAsync } from '../../hooks/useAsync'
import { getFieldGeo } from '../../services/geo'
import { formatDate, formatNumber } from '../../utils/format'

const acres = (v) => (v == null ? '-' : `${formatNumber(v)} ac`)

function AreaStat({ label, value, hint }) {
  return (
    <div className="rounded-md border border-stone-200 bg-white px-3 py-2">
      <p className="micro-label">{label}</p>
      <p className="font-display text-base font-bold leading-tight tabular-nums sm:text-lg">{value}</p>
      {hint && <p className="text-[11px] leading-tight text-ink-faint">{hint}</p>}
    </div>
  )
}

function JobRow({ job }) {
  return (
    <li className="flex items-center justify-between gap-2 py-2 text-sm">
      <div className="min-w-0">
        <p className="truncate font-medium">{job.service}</p>
        <p className="text-xs text-ink-muted">{job.reference} - {formatDate(job.scheduled_start || job.requested_date)}{job.actual_quantity != null ? ` - ${formatNumber(job.actual_quantity)} done` : ''}</p>
      </div>
      <StatusBadge kind="booking" status={job.status} />
    </li>
  )
}

/** Side-panel body for one field: boundary, estimated vs recorded vs actually worked acres, farmer, history. */
export function FieldDetailPanel({ fieldId, canEdit, onEditBoundary, reloadKey }) {
  const { data: f, loading, error, reload } = useAsync(() => getFieldGeo(fieldId), [fieldId, reloadKey])
  if (loading) return <div className="space-y-3 p-4"><Skeleton className="h-40 w-full" /><Skeleton className="h-16 w-full" /><Skeleton className="h-24 w-full" /></div>
  if (error) return <div className="p-4"><ErrorState message={error} onRetry={reload} /></div>
  const cmp = f.area_comparison
  return (
    <div className="space-y-4 p-4">
      <div>
        <p className="micro-label">Field</p>
        <h3 className="font-display text-xl font-bold tracking-[-0.02em]">{f.name}</h3>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
          <span className="inline-flex items-center gap-1"><User className="h-3.5 w-3.5" />{f.farmer.name}</span>
          <span>{f.village.name}</span>
          {f.crop && <span className="inline-flex items-center gap-1"><Sprout className="h-3.5 w-3.5" />{f.crop}</span>}
        </p>
      </div>

      <FieldMiniMap geometry={f.geometry} latitude={f.latitude} longitude={f.longitude} height={190} />
      {!f.geometry && f.location_kind === 'village_centre' && <p className="text-xs text-ink-muted">Shown at the village centre until a boundary is drawn.</p>}

      <div className="grid grid-cols-3 gap-2">
        <AreaStat label="Map estimate" value={acres(f.mapped_acres)} hint={f.mapped_acres == null ? 'no boundary yet' : 'from boundary'} />
        <AreaStat label="Recorded" value={acres(f.declared_acres)} hint="as entered" />
        <AreaStat label="Worked" value={acres(f.actual_acres)} hint={f.actual_acres_jobs ? `${f.actual_acres_jobs} completed job${f.actual_acres_jobs > 1 ? 's' : ''}` : 'no completed jobs'} />
      </div>
      {cmp.needs_review && (
        <div role="note" className="flex gap-2 rounded-md border border-warning-border bg-warning-soft px-3 py-2.5 text-sm text-warning">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <div><Badge tone="warning">For manager review</Badge><p className="mt-1">{cmp.message}</p></div>
        </div>
      )}
      {!cmp.needs_review && cmp.difference_pct != null && <p className="text-sm text-ink-muted">{cmp.message} ({cmp.difference_pct > 0 ? '+' : ''}{cmp.difference_pct}%)</p>}
      <p className="text-xs text-ink-faint">{ESTIMATE_LABEL}. Worked acres add up every completed acre-billed pass on this field.</p>

      {canEdit && (
        <Button variant="secondary" icon={<PencilRuler className="h-4 w-4" />} onClick={onEditBoundary} className="w-full">
          {f.geometry ? 'Edit boundary' : 'Draw boundary'}
        </Button>
      )}

      <section>
        <h4 className="micro-label mb-1">Upcoming bookings</h4>
        {f.upcoming_bookings.length ? <ul className="divide-y divide-stone-200/70">{f.upcoming_bookings.map((j) => <JobRow key={j.id} job={j} />)}</ul>
          : <p className="text-sm text-ink-muted">Nothing booked for this field.</p>}
      </section>
      <section>
        <h4 className="micro-label mb-1">Previous jobs</h4>
        {f.previous_jobs.length ? <ul className="divide-y divide-stone-200/70">{f.previous_jobs.map((j) => <JobRow key={j.id} job={j} />)}</ul>
          : <p className="text-sm text-ink-muted">No completed jobs yet.</p>}
      </section>
    </div>
  )
}
