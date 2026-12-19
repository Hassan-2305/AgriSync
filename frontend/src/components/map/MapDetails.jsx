import { Link } from 'react-router-dom'
import { Badge, StatusBadge } from '../ui'
import { formatDateTime, formatNumber } from '../../utils/format'

const Row = ({ k, children }) => (
  <div className="flex justify-between gap-3 py-1.5 text-sm"><dt className="text-ink-muted">{k}</dt><dd className="text-right font-medium">{children}</dd></div>
)
const Head = ({ eyebrow, title, children }) => (
  <div>
    <p className="micro-label">{eyebrow}</p>
    <h3 className="font-display text-xl font-bold tracking-[-0.02em]">{title}</h3>
    {children}
  </div>
)

export function DepotDetail({ depot }) {
  return (
    <div className="space-y-3 p-4">
      <Head eyebrow="Depot" title={depot.name} />
      <p className="text-sm text-ink-muted">All machines start here. Travel times in KrishiFlow are straight-line estimates at an average speed, not road routing.</p>
    </div>
  )
}

export function VillageDetail({ village, fields, jobs, onFilter, onSelect }) {
  const mine = fields.filter((f) => f.village.id === village.id)
  const vj = jobs.filter((j) => j.village_id === village.id)
  return (
    <div className="space-y-4 p-4">
      <Head eyebrow={`Village - ${village.district}`} title={village.name} />
      <dl className="divide-y divide-stone-200/70 rounded-md border border-stone-200 bg-white px-3">
        <Row k="Open jobs">{village.open_demand}</Row>
        {Object.entries(village.bookings_by_status).map(([s, n]) => <Row key={s} k={<StatusBadge kind="booking" status={s} />}>{n}</Row>)}
        <Row k="Distance from depot">{village.distance_km != null ? `${formatNumber(village.distance_km)} km (approx.)` : '-'}</Row>
        <Row k="Saved fields">{mine.length}</Row>
      </dl>
      <button type="button" onClick={() => onFilter(village.id)} className="text-sm font-semibold text-forest underline-offset-2 hover:underline">Show only {village.name}</button>
      {vj.length > 0 && (
        <section>
          <h4 className="micro-label mb-1">Scheduled jobs here</h4>
          <ul className="divide-y divide-stone-200/70">
            {vj.map((j) => <li key={j.id}><button type="button" onClick={() => onSelect({ type: 'job', id: j.id })} className="flex w-full items-center justify-between gap-2 py-2 text-left text-sm hover:text-forest"><span className="truncate">{j.reference} - {j.service}</span><StatusBadge kind="booking" status={j.status} /></button></li>)}
          </ul>
        </section>
      )}
      {mine.length > 0 && (
        <section>
          <h4 className="micro-label mb-1">Fields</h4>
          <ul className="divide-y divide-stone-200/70">
            {mine.map((f) => <li key={f.id}><button type="button" onClick={() => onSelect({ type: 'field', id: f.id })} className="flex w-full justify-between gap-2 py-2 text-left text-sm hover:text-forest"><span className="truncate">{f.name} - {f.farmer.name}</span><span className="tabular-nums text-ink-muted">{formatNumber(f.mapped_acres ?? f.declared_acres)} ac</span></button></li>)}
          </ul>
        </section>
      )}
    </div>
  )
}

const BASIS = { scheduled_field: 'Scheduled at the field', scheduled_village: 'Scheduled in the village (approximate point)', unknown: 'Unknown' }

export function JobDetail({ job, onSelect }) {
  return (
    <div className="space-y-4 p-4">
      <Head eyebrow="Scheduled job" title={job.service}><p className="mt-1 text-sm text-ink-muted">{job.reference} - {job.farmer}, {job.village}</p></Head>
      <StatusBadge kind="booking" status={job.status} />
      <dl className="divide-y divide-stone-200/70 rounded-md border border-stone-200 bg-white px-3">
        <Row k="Start">{formatDateTime(job.scheduled_start)}</Row>
        <Row k="End">{formatDateTime(job.scheduled_end)}</Row>
        <Row k="Machines">{job.equipment.length ? job.equipment.map((e) => e.code).join(', ') : '-'}</Row>
        <Row k="Operator">{job.operators.length ? job.operators.join(', ') : '-'}</Row>
        <Row k="Urgency">{['Normal', 'High', 'Critical'][job.urgency] || '-'}</Row>
      </dl>
      <p className="rounded-md bg-stone-100 px-3 py-2 text-xs text-ink-muted">{BASIS[job.location_basis]}. This is the planned location, not a live GPS position.</p>
      <div className="flex gap-4 text-sm font-semibold text-forest">
        {job.field_id && <button type="button" onClick={() => onSelect({ type: 'field', id: job.field_id })} className="hover:underline">Open field</button>}
        <Link to="/scheduling" className="hover:underline">Open schedule</Link>
      </div>
    </div>
  )
}

export function BreakdownDetail({ b }) {
  return (
    <div className="space-y-4 p-4">
      <Head eyebrow="Breakdown" title={b.equipment || 'Machine'}><p className="mt-1 text-sm text-ink-muted">{b.equipment_code}</p></Head>
      <div className="flex gap-2"><Badge tone="danger" dot>{b.status || 'reported'}</Badge>{b.severity && <Badge tone="warning">{b.severity}</Badge>}</div>
      {b.description && <p className="text-sm">{b.description}</p>}
      <dl className="divide-y divide-stone-200/70 rounded-md border border-stone-200 bg-white px-3">
        <Row k="Reported">{b.reported_at ? formatDateTime(b.reported_at) : '-'}</Row>
        {b.location_text && <Row k="Location note">{b.location_text}</Row>}
      </dl>
      <p className="rounded-md bg-stone-100 px-3 py-2 text-xs text-ink-muted">Last reported location from the breakdown report, not live tracking.</p>
      <Link to="/fleet" className="text-sm font-semibold text-forest hover:underline">Open fleet health</Link>
    </div>
  )
}
