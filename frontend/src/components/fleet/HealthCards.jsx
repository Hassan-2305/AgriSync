import { AlertTriangle, ClipboardList, History, OctagonAlert, ShieldCheck, Wrench } from 'lucide-react'
import { Badge, Button, Drawer, EmptyState, ErrorState, Furrow, Skeleton } from '../ui'
import { CategoryIcon } from '../equipment/CategoryIcon'
import { useAsync } from '../../hooks/useAsync'
import { getTimeline } from '../../services/fleet'
import { formatDate, formatINR, formatNumber } from '../../utils/format'
import { cn } from '../../utils/cn'
import { MAINT, ORDER_STATUS, stamp } from './fleetMeta'

/** The dark "control room" strip: live counts straight from /fleet/health/ (no invented numbers). */
export function ControlRoomHeader({ health }) {
  const c = health.counts || {}
  const down = (c.breakdown || 0) + (c.under_repair || 0) + (c.out_of_service || 0)
  const attention = (c.service_overdue || 0) + (c.service_due || 0) + (c.service_approaching || 0)
  const total = health.machines.length
  const tiles = [
    { label: 'Healthy', value: c.healthy || 0, dot: 'bg-leaf-300' },
    { label: 'Service coming up', value: attention, dot: 'bg-harvest-400' },
    { label: 'Down for repair', value: down, dot: 'bg-danger' },
    { label: 'Open breakdowns', value: health.open_incidents, dot: 'bg-danger' },
    { label: 'Open work orders', value: health.open_orders, dot: 'bg-white' },
    { label: 'Low-stock parts', value: health.low_stock, dot: 'bg-harvest-400' },
  ]
  return (
    <section aria-label="Fleet control room" className="relative overflow-hidden rounded-md bg-forest p-5 text-white">
      <Furrow className="text-leaf/25" lines={9} />
      <div className="relative">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-forest-200">Fleet control room</p>
        <p className="font-kpi mt-1 text-4xl leading-none sm:text-5xl">{total - down}<span className="ml-2 font-sans text-lg font-bold tracking-normal text-forest-200 sm:text-xl">of {total} machines fit to work</span></p>
        <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
          {tiles.map((t) => (
            <li key={t.label} className="flex items-center gap-2 text-xs text-forest-100">
              <span className={cn('h-2 w-2 shrink-0 rounded-full', t.dot)} aria-hidden />
              <span className="num text-lg font-bold text-white">{t.value}</span>
              <span className="min-w-0 leading-tight">{t.label}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/** Segmented progress to the next service: fills over the machine's own interval, turns red past the due point. */
function ServiceProgress({ m }) {
  if (m.progress_pct == null) return <p className="text-xs text-ink-faint">No hour meter or service interval on record</p>
  const pct = Math.max(0, Math.min(100, m.progress_pct))
  const over = m.hours_overdue > 0
  const meta = MAINT[m.maintenance_status] ?? MAINT.healthy
  const segments = 20
  const lit = Math.max(pct > 0 ? 1 : 0, Math.round((pct / 100) * segments))
  const tone = over ? 'bg-danger' : m.maintenance_status === 'healthy' ? 'bg-leaf-400' : meta.bar
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="num text-ink-soft"><b className="text-ink">{formatNumber(m.engine_hours)}</b> h now</span>
        <span className={cn('num font-semibold', over ? 'text-danger' : 'text-ink-muted')}>
          {over ? `${formatNumber(m.hours_overdue)} h past service` : `${formatNumber(m.hours_to_service)} h to service`}
        </span>
      </div>
      <div role="progressbar" aria-label="Engine hours used in the current service interval" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}
        className="mt-1.5 flex h-2 gap-[2px]">
        {Array.from({ length: segments }, (_, i) => <span key={i} className={cn('flex-1 rounded-[1px]', i < lit ? tone : 'bg-stone-200')} />)}
      </div>
      <p className="num mt-1.5 flex justify-between text-[11px] text-ink-muted">
        <span>Last service {m.last_service_hours != null ? `${formatNumber(m.last_service_hours)} h` : '-'}{m.last_service_date ? `, ${formatDate(m.last_service_date)}` : ''}</span>
        <span>Due {formatNumber(m.next_service_hours)} h</span>
      </p>
    </div>
  )
}

export function MachineHealthCard({ m, isManager, onHistory, onReport, onOrder, onOpenIncident }) {
  const meta = MAINT[m.maintenance_status] ?? MAINT.healthy
  const down = ['breakdown', 'under_repair', 'out_of_service'].includes(m.maintenance_status)
  return (
    <article className={cn('flex flex-col rounded-md border bg-white p-4 transition-colors duration-150', down ? 'border-danger-border bg-stone-50' : 'border-stone-200 hover:border-stone-300')}>
      <header className="flex items-start gap-3">
        <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-md', down ? 'bg-danger-soft text-danger' : 'bg-forest-50 text-forest-500')}><CategoryIcon category={m.category} /></span>
        <div className="min-w-0 flex-1">
          <p className="font-kpi text-lg leading-none">{m.code}</p>
          <p className="mt-1 truncate text-xs text-ink-muted" title={m.name}>{m.name}</p>
        </div>
        <Badge tone={meta.tone} dot>{meta.label}</Badge>
      </header>
      <div className="mt-4"><ServiceProgress m={m} /></div>
      {!m.allocatable && (
        <p className="mt-3 flex items-start gap-1.5 rounded bg-danger-soft px-2.5 py-1.5 text-xs text-danger"><OctagonAlert className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />{m.allocatable_reason}</p>
      )}
      {m.mandatory_service_block && m.allocatable && m.hours_overdue > 0 && (
        <p className="mt-3 flex items-start gap-1.5 rounded bg-warning-soft px-2.5 py-1.5 text-xs text-warning"><AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />Mandatory service block will stop auto-booking soon.</p>
      )}
      {m.active_orders.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {m.active_orders.map((o) => <li key={o.id}><Badge tone={ORDER_STATUS[o.status]?.tone}>{o.reference}: {ORDER_STATUS[o.status]?.label}</Badge></li>)}
        </ul>
      )}
      <footer className="mt-4 flex flex-wrap gap-2 pt-1">
        <Button size="sm" variant="secondary" icon={<History className="h-4 w-4" />} onClick={() => onHistory(m)}>History</Button>
        {isManager && m.open_incident && <Button size="sm" variant="secondary" icon={<Wrench className="h-4 w-4" />} onClick={() => onOpenIncident(m.open_incident)}>Open incident</Button>}
        {isManager && !m.open_incident && m.maintenance_status !== 'out_of_service' && (
          <>
            <Button size="sm" variant="ghost" icon={<ClipboardList className="h-4 w-4" />} onClick={() => onOrder(m)}>Service order</Button>
            <Button size="sm" variant="ghost" className="text-danger" icon={<OctagonAlert className="h-4 w-4" />} onClick={() => onReport(m)}>Report breakdown</Button>
          </>
        )}
      </footer>
    </article>
  )
}

const EVENT_ICON = { breakdown: OctagonAlert, order_opened: ClipboardList, order_completed: ShieldCheck }

export function TimelineDrawer({ machine, onClose }) {
  const { data, loading, error, reload } = useAsync(() => getTimeline(machine.id), [machine?.id], { enabled: !!machine })
  return (
    <Drawer open={!!machine} onOpenChange={(o) => !o && onClose()} title={machine ? `${machine.code} maintenance history` : ''} description={machine?.name}>
      {loading && !data ? <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}</div>
        : error ? <ErrorState message={error} onRetry={reload} />
          : !data?.events.length ? <EmptyState icon={History} title="No maintenance history yet" description="Service orders and breakdowns for this machine will appear here." />
            : (
              <ol className="relative space-y-5 border-l border-stone-200 pl-5">
                {data.events.map((e, i) => {
                  const Icon = EVENT_ICON[e.type] ?? ClipboardList
                  return (
                    <li key={i} className="relative">
                      <span className={cn('absolute -left-[1.85rem] flex h-6 w-6 items-center justify-center rounded-full ring-4 ring-white', e.type === 'breakdown' ? 'bg-danger-soft text-danger' : e.type === 'order_completed' ? 'bg-success-soft text-success' : 'bg-info-soft text-info')}><Icon className="h-3.5 w-3.5" aria-hidden /></span>
                      <p className="text-sm font-semibold text-ink">{e.title}</p>
                      <p className="num text-xs text-ink-muted">{stamp(e.at)}{e.cost ? ` - ${formatINR(e.cost)}` : ''}</p>
                      {e.detail && <p className="mt-1 text-sm text-ink-soft">{e.detail}</p>}
                    </li>
                  )
                })}
              </ol>
            )}
    </Drawer>
  )
}
