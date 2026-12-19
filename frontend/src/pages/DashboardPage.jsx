import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { PageHeader, Panel, Skeleton, ErrorState, buttonVariants } from '../components/ui'
import { ActivityChart } from '../components/charts/ActivityChart'
import { FleetBreakdown } from '../components/charts/FleetBreakdown'
import { AlertsList } from '../components/dashboard/AlertsList'
import { DispatchTimeline } from '../components/dashboard/DispatchTimeline'
import { FinanceStrip } from '../components/dashboard/FinanceStrip'
import { OperationsBlock } from '../components/dashboard/OperationsBlock'
import { RecentBookings } from '../components/dashboard/RecentBookings'
import { SecondaryMetrics } from '../components/dashboard/SecondaryMetrics'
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
  const { data, loading, error, reload } = useAsync(getDashboard)

  useEffect(() => {
    const t = setInterval(() => reload({ silent: true }), 60000)
    return () => clearInterval(t)
  }, [reload])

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
          <div className="rise grid gap-4 lg:grid-cols-3" style={{ '--i': 0 }}>
            <div className="lg:col-span-2"><OperationsBlock totals={data.totals} todayCount={data.today_schedule.length} schedule={data.today_schedule} /></div>
            <SecondaryMetrics totals={data.totals} />
          </div>

          {data.finance && <div className="rise" style={{ '--i': 1 }}><FinanceStrip finance={data.finance} /></div>}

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
