import { useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Bell } from 'lucide-react'
import { PageHeader, Panel, Skeleton, ErrorState, buttonVariants } from '../components/ui'
import { ActivityChart } from '../components/charts/ActivityChart'
import { FleetBreakdown } from '../components/charts/FleetBreakdown'
import { AlertsList } from '../components/dashboard/AlertsList'
import { DispatchTimeline } from '../components/dashboard/DispatchTimeline'
import { FinanceStrip } from '../components/dashboard/FinanceStrip'
import { OperationsBlock } from '../components/dashboard/OperationsBlock'
import { RecentBookings } from '../components/dashboard/RecentBookings'
import { SecondaryMetrics } from '../components/dashboard/SecondaryMetrics'
import { RangeKpis } from '../components/dashboard/RangeKpis'
import { RangeFilter, toParams } from '../components/analytics/RangeFilter'
import { useLocalStorage } from '../hooks/useLocalStorage'
import { getActionSummary } from '../services/analytics'
import { useAuth } from '../services/auth'
import { useAsync } from '../hooks/useAsync'
import { getDashboard } from '../services/dashboard'
import { formatDate, greeting, pluralize } from '../utils/format'

function DashboardSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading dashboard">
      <div className="grid gap-4 lg:grid-cols-3"><Skeleton className="h-[22rem] rounded-lg lg:col-span-2" /><Skeleton className="h-[22rem] rounded-lg" /></div>
      <Skeleton className="h-40 rounded-lg" />
      <div className="grid gap-4 lg:grid-cols-3"><Skeleton className="h-[22rem] lg:col-span-2" /><Skeleton className="h-[22rem]" /></div>
      <div className="grid gap-4 lg:grid-cols-3"><Skeleton className="h-72 lg:col-span-2" /><Skeleton className="h-72" /></div>
    </div>
  )
}

export default function DashboardPage() {
  const { user } = useAuth()
  const [range, setRange] = useLocalStorage('kf_dashboard_range', { range: 'month' })
  const params = useMemo(() => toParams(range), [range])
  const { data, loading, error, reload } = useAsync(() => getDashboard(params), [JSON.stringify(params)])
  const actions = useAsync(getActionSummary, [])

  useEffect(() => {
    const t = setInterval(() => { reload({ silent: true }); actions.reload({ silent: true }) }, 60000)
    return () => clearInterval(t)
  }, [reload, actions.reload]) // eslint-disable-line react-hooks/exhaustive-deps

  const firstName = (user?.full_name || user?.username || '').split(' ')[0]
  const summary = data
    ? `${pluralize(data.totals.in_progress, 'job')} running now, ${pluralize(data.today_schedule.length, 'job')} on today's dispatch, ${pluralize(data.totals.pending, 'request')} waiting to be scheduled.`
    : 'Loading the latest numbers...'

  return (
    <>
      <PageHeader eyebrow={formatDate(new Date())} title={`${greeting()}, ${firstName}`} description={summary}
        actions={<Link to="/bookings" className={buttonVariants({ variant: 'accent' })}>Open bookings <ArrowRight className="h-4 w-4" aria-hidden /></Link>} />

      {loading && !data ? <DashboardSkeleton /> : error && !data ? (
        <Panel><ErrorState message={error} onRetry={reload} /></Panel>
      ) : (
        <div className="space-y-6">
          <div className="rise space-y-4" style={{ '--i': 0 }}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <RangeFilter value={range} onChange={setRange} resolved={data.range} />
              {actions.data && (
                <Link to="/actions" className="group flex items-center gap-3 rounded-lg border border-stone-200 bg-white px-4 py-2.5 shadow-sm transition-colors hover:border-forest-300">
                  <Bell className="h-4 w-4 text-forest-400" aria-hidden />
                  <span className="text-sm"><b className="num font-display">{actions.data.open}</b> open alert{actions.data.open === 1 ? '' : 's'}
                    {actions.data.by_severity.critical > 0 && <b className="num ml-1.5 rounded-full bg-danger px-2 py-0.5 text-xs text-white">{actions.data.by_severity.critical} critical</b>}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-ink-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
                </Link>
              )}
            </div>
            <RangeKpis kpis={data.kpis} />
          </div>

          <div className="rise grid gap-4 lg:grid-cols-3" style={{ '--i': 0 }}>
            <div className="lg:col-span-2"><OperationsBlock totals={data.totals} todayCount={data.today_schedule.length} schedule={data.today_schedule} /></div>
            <SecondaryMetrics totals={data.totals} />
          </div>

          {data.finance && <div className="rise" style={{ '--i': 1 }}><p className="micro-label mb-2">All-time billing position</p><FinanceStrip finance={data.finance} /></div>}

          <div className="rise grid gap-4 lg:grid-cols-3" style={{ '--i': 2 }}>
            <Panel className="lg:col-span-2" caption="Last 14 days" title="Booking activity"><ActivityChart data={data.activity} /></Panel>
            <Panel caption="By category" title="Fleet availability"><FleetBreakdown data={data.equipment_breakdown} /></Panel>
          </div>

          <div className="rise grid gap-4 lg:grid-cols-3" style={{ '--i': 3 }}>
            <Panel className="lg:col-span-2" caption="06:00 - 18:00" title="Today's dispatch"
              action={<Link to="/scheduling" className="inline-flex items-center gap-1 text-xs font-semibold text-forest-500 hover:underline">Open scheduling <ArrowRight className="h-3 w-3" aria-hidden /></Link>}>
              <DispatchTimeline items={data.today_schedule} />
            </Panel>
            <Panel caption="Needs attention" title="Operational alerts"><AlertsList alerts={data.alerts} /></Panel>
          </div>

          <div className="rise" style={{ '--i': 4 }}>
            <Panel flush caption="Latest requests" title="Recent bookings"
              action={<Link to="/bookings" className="inline-flex items-center gap-1 text-xs font-semibold text-forest-500 hover:underline">View all <ArrowRight className="h-3 w-3" aria-hidden /></Link>}>
              <RecentBookings rows={data.recent_bookings} />
            </Panel>
          </div>
        </div>
      )}
    </>
  )
}
