import { Link } from 'react-router-dom'
import { AlertTriangle, ArrowRight, Wrench } from 'lucide-react'
import { Badge } from '../ui'
import { formatINR, formatNumber } from '../../utils/format'
import { cn } from '../../utils/cn'

const dash = (v, f = (x) => x) => (v === null || v === undefined ? '-' : f(v))

function Tile({ label, value, hint, tone, className }) {
  return (
    <div className={cn('min-w-0 p-4 sm:p-5', className)}>
      <p className="micro-label">{label}</p>
      <p className={cn('font-kpi mt-1.5 text-[1.625rem] leading-none sm:text-[1.875rem]', { danger: 'text-danger', warning: 'text-warning', success: 'text-success' }[tone])}>{value}</p>
      {hint && <p className="mt-1.5 text-xs leading-snug text-ink-muted">{hint}</p>}
    </div>
  )
}

function Group({ title, caption, children, cols = 'lg:grid-cols-4' }) {
  return (
    <section aria-label={title} className="rounded-lg border border-stone-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-stone-200/80 px-4 py-3 sm:px-5">
        <h2 className="font-display text-[0.9375rem] font-bold tracking-[-0.015em]">{title}</h2>
        {caption && <p className="text-xs text-ink-muted">{caption}</p>}
      </header>
      <div className={cn('grid grid-cols-2 [&>*]:border-stone-200/80 max-sm:[&>*:nth-child(even)]:border-l max-sm:[&>*:nth-child(n+3)]:border-t sm:[&>*+*]:border-l', cols)}>{children}</div>
    </section>
  )
}

/** Range-aware KPI block (owner command centre). Every number comes from `data.kpis` (server-side aggregates). */
export function RangeKpis({ kpis }) {
  const { farmers, equipment, jobs, utilisation, attention, money } = kpis
  const range = kpis.range.label
  const emi = money?.emi
  return (
    <div className="space-y-4">
      <Group title="Operations" caption={`${range}; "now" figures are live`}>
        <Tile label="Farmers" value={dash(farmers?.total, formatNumber)} hint={farmers ? `${farmers.active_in_range} booked in this period` : undefined} />
        <Tile label="Machines available" value={dash(equipment?.available_now)} hint={equipment ? `of ${equipment.total} in the fleet, ${equipment.in_use_now} on a job now` : undefined} tone={equipment?.available_now === 0 ? 'danger' : undefined} />
        <Tile label="Active jobs now" value={dash(jobs?.active_now)} hint="Started and not yet completed" />
        <Tile label="Fleet utilisation" value={dash(utilisation?.pct, (v) => `${v}%`)} hint={utilisation ? `${Math.round(utilisation.reserved_hours)} of ${Math.round(utilisation.available_hours)} working hours reserved` : undefined} />
        <Tile label="Pending bookings" value={dash(jobs?.pending_now)} hint={jobs ? `${jobs.pending_in_range} raised in this period` : undefined} tone={jobs?.pending_now > 0 ? 'warning' : undefined} />
        <Tile label="Completed in period" value={dash(jobs?.completed_in_range)} hint={jobs ? `${jobs.created_in_range} new bookings in the period` : undefined} />
        <div className="col-span-2 min-w-0 p-4 sm:p-5 lg:col-span-2">
          <p className="micro-label flex items-center gap-1.5"><Wrench className="h-3.5 w-3.5" aria-hidden />Equipment needing attention</p>
          {!attention ? <p className="mt-2 text-sm text-ink-muted">Not available right now.</p> : attention.count === 0 ? (
            <p className="mt-2 text-sm font-semibold text-success">Every machine is healthy and in service.</p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {attention.items.slice(0, 4).map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-2 text-sm"><span className="min-w-0 truncate"><b>{e.code}</b> <span className="text-ink-muted">{e.name}</span></span>
                  <Badge tone={e.state === 'service_due' ? 'warning' : 'danger'}>{e.reason}</Badge></li>
              ))}
              <li><Link to="/fleet" className="inline-flex items-center gap-1 text-xs font-semibold text-forest-500 hover:underline">{attention.count > 4 ? `${attention.count - 4} more - ` : ''}Open fleet health <ArrowRight className="h-3 w-3" aria-hidden /></Link></li>
            </ul>
          )}
        </div>
      </Group>

      {money && (
        <Group title="Money" caption={`${range}. Invoiced and collected are different things`} cols="lg:grid-cols-4">
          <Tile label="Invoiced revenue" value={dash(money.invoiced, formatINR)} hint="Bills raised in the period" />
          <Tile label="Collected cash" value={dash(money.collected, formatINR)} hint="Payments received in the period" tone="success" />
          <Tile label="Outstanding dues" value={dash(money.outstanding_total, formatINR)} hint={money.outstanding_from_range !== null ? `${formatINR(money.outstanding_from_range)} of it from this period's bills` : 'Unpaid balance today'} tone={money.outstanding_total > 0 ? 'danger' : undefined} />
          <Tile label="Upcoming EMI (30 days)" value={emi ? formatINR(emi.upcoming_total) : '-'} hint={emi ? `${emi.upcoming_count} instalment(s)${emi.overdue_count ? `; ${formatINR(emi.overdue_total)} already overdue` : ''}` : undefined} tone={emi?.overdue_count ? 'warning' : undefined} />
          <Tile label="Fuel spend" value={dash(money.fuel_cost, formatINR)} hint="Diesel fill-ups in the period" />
          <Tile label="Maintenance spend" value={dash(money.maintenance_cost, formatINR)} hint="Completed work orders" />
          <Tile label="Operator wages" value={dash(money.operator_wages, formatINR)} hint="Wage entries dated in the period" />
          <Tile label="Running costs" value={dash(money.operating_costs, formatINR)} hint="Fuel + maintenance + wages (no EMI)" />
        </Group>
      )}
      {kpis.warnings?.length > 0 && (
        <p role="status" className="flex items-start gap-2 rounded-md border border-warning-border bg-warning-soft/70 px-4 py-2.5 text-xs text-ink-soft">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden />Some figures could not be read right now and show "-": {kpis.warnings.join(', ')}.
        </p>
      )}
    </div>
  )
}
