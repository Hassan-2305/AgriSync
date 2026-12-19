import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button, ConfirmDialog, ErrorState, Input, KpiStat, PageHeader, Skeleton } from '../components/ui'
import { BookingDrawer } from '../components/bookings/BookingDrawer'
import { useBookingActions } from '../components/bookings/useBookingActions'
import { AllocationResult } from '../components/scheduling/AllocationResult'
import { PendingQueue } from '../components/scheduling/PendingQueue'
import { Timeline } from '../components/scheduling/Timeline'
import { TimelineLegend } from '../components/scheduling/TimelineLegend'
import { addDays, dayLabel, daysBetween, istDateKey, summarise } from '../components/scheduling/timelineUtils'
import { useAsync } from '../hooks/useAsync'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { useAuth } from '../services/auth'
import { listBookings } from '../services/bookings'
import { listEquipment } from '../services/equipment'
import { listOperators } from '../services/operators'
import { autoAllocate, listReservations } from '../services/scheduling'
import { errorMessage } from '../utils/errors'
import { formatNumber, todayISO } from '../utils/format'
import { cn } from '../utils/cn'

const SPANS = [{ value: 1, label: 'Day' }, { value: 3, label: '3 days' }]

export default function SchedulingPage() {
  const { isManager } = useAuth()
  const isWide = useMediaQuery('(min-width: 1280px)')
  const [date, setDate] = useState(todayISO())
  const [span, setSpan] = useState(1)
  const [queueOpen, setQueueOpen] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [selectedId, setSelectedId] = useState(null)
  const [confirmAuto, setConfirmAuto] = useState(false)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState(null)

  const days = useMemo(() => Array.from({ length: span }, (_, i) => addDays(date, i)), [date, span])
  const refresh = () => setRefreshKey((k) => k + 1)

  const queue = useAsync(() => listBookings({ status: 'pending', ordering: 'created_at', page_size: 100 }), [refreshKey])
  const res = useAsync(() => listReservations({ date_from: days[0], date_to: days[days.length - 1] }), [days[0], span, refreshKey])
  const equipment = useAsync(listEquipment, [refreshKey])
  const operators = useAsync(listOperators, [refreshKey])
  const actions = useBookingActions({ onChanged: refresh })

  const reservations = res.data ?? []
  const stats = useMemo(() => summarise(reservations, days, equipment.data ?? []), [reservations, days, equipment.data])
  const serviceNames = useMemo(() => [...new Set(reservations.map((r) => r.service_name))].sort(), [reservations])
  const loadError = res.error || equipment.error || operators.error
  const pendingCount = queue.data?.count ?? 0

  // After a booking is scheduled, refresh and jump to its day if it is not on screen.
  const onScheduled = (_booking, scheduled) => {
    refresh()
    if (scheduled?.scheduled_start) {
      const day = istDateKey(scheduled.scheduled_start)
      if (daysBetween(days[0], day) < 0 || daysBetween(days[0], day) >= span) setDate(day)
    }
  }

  const runAuto = async () => {
    setRunning(true)
    try {
      const out = await autoAllocate()
      setResult(out)
      setConfirmAuto(false)
      refresh()
      if (out.scheduled > 0) toast.success(`${out.scheduled} of ${out.total} bookings scheduled`)
      else toast.info(out.total ? 'No booking could be scheduled. See the reasons below.' : 'There were no pending bookings.')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally { setRunning(false) }
  }

  const shift = (n) => setDate((d) => addDays(d, n * span))
  const isToday = date === todayISO()
  const title = span === 1 ? dayLabel(date, 'EEEE, d MMMM yyyy') : `${dayLabel(days[0], 'd MMM')} - ${dayLabel(days[days.length - 1], 'd MMM yyyy')}`

  return (
    <>
      <PageHeader eyebrow="Operations" title="Scheduling" description="Who gets which machine and operator, and when. Requests are served first come, first served."
        actions={isManager && (
          <Button variant="accent" icon={<Wand2 className="h-4 w-4" />} disabled={pendingCount === 0} onClick={() => setConfirmAuto(true)}>Run automatic allocation</Button>
        )} />

      <div className="grid items-start gap-6 xl:grid-cols-[22rem_minmax(0,1fr)]">
        <PendingQueue bookings={queue.data?.results} loading={queue.loading} error={queue.error} onRetry={queue.reload} isManager={isManager}
          collapsible={!isWide} expanded={isWide || queueOpen} onToggle={() => setQueueOpen((o) => !o)} date={date}
          onScheduled={onScheduled} onOpen={(b) => setSelectedId(b.id)} />

        <div className="flex min-w-0 flex-col gap-4">
          {result && <AllocationResult result={result} onDismiss={() => setResult(null)} onShowDate={setDate} />}

          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-stone-200 bg-white p-2.5 shadow-[0_1px_2px_rgba(32,41,35,0.04)]">
            <div className="flex items-center gap-1 rounded-md bg-stone-100 p-0.5">
              <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Previous" onClick={() => shift(-1)}><ChevronLeft className="h-4 w-4" /></Button>
              <Button variant="secondary" size="sm" onClick={() => setDate(todayISO())} disabled={isToday && span === 1}>Today</Button>
              <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Next" onClick={() => shift(1)}><ChevronRight className="h-4 w-4" /></Button>
            </div>
            <div className="num order-last min-w-0 basis-full sm:order-none sm:basis-auto sm:flex-1">
              <p className="micro-label flex items-center gap-2">{span === 1 ? dayLabel(date, 'EEEE') : `${span} day view`}{isToday && span === 1 && <span className="rounded-full bg-leaf-100 px-2 py-px text-[10px] font-bold normal-case tracking-normal text-leaf-600">Today</span>}</p>
              <h2 className="truncate font-display text-xl font-extrabold leading-tight tracking-tight">{span === 1 ? dayLabel(date, 'd MMMM yyyy') : title}</h2>
            </div>
            <Input type="date" aria-label="Go to date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-40" />
            <div role="group" aria-label="Number of days" className="flex rounded-md bg-stone-100 p-0.5">
              {SPANS.map((s) => (
                <button key={s.value} type="button" aria-pressed={span === s.value} onClick={() => setSpan(s.value)}
                  className={cn('h-9 rounded px-3 text-xs font-semibold transition-[background-color,box-shadow,color] duration-150', span === s.value ? 'bg-white text-ink shadow-sm ring-1 ring-stone-200' : 'text-ink-muted hover:text-ink')}>{s.label}</button>
              ))}
            </div>
          </div>

          <div className="order-3 grid grid-cols-2 overflow-hidden rounded-lg border border-stone-200 bg-white md:order-none md:grid-cols-4 md:divide-x md:divide-stone-200 max-md:[&>*:nth-child(n+3)]:border-t max-md:[&>*:nth-child(even)]:border-l max-md:[&>*]:border-stone-200 [&>*]:p-4">
            <KpiStat label="Jobs on the board" value={res.loading && !res.data ? '-' : stats.jobs} loading={res.loading && !res.data} />
            <KpiStat label="Machine hours booked" value={`${formatNumber(stats.machineHours)} h`} loading={res.loading && !res.data} />
            <div>
              <KpiStat label="Machine utilisation" value={`${stats.utilisation}%`} hint={`${stats.usable} machines in service`} loading={res.loading && !res.data} />
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-stone-200" role="progressbar" aria-label="Machine utilisation" aria-valuemin={0} aria-valuemax={100} aria-valuenow={stats.utilisation}><div className="h-full rounded-full bg-gradient-to-r from-leaf to-forest-400 transition-[width] duration-200" style={{ width: `${Math.min(100, stats.utilisation)}%` }} /></div>
            </div>
            <KpiStat label="Conflicts" value={stats.conflicts} tone={stats.conflicts ? 'danger' : 'success'} hint={stats.conflicts ? 'Booked on unavailable machines' : 'All clear'} loading={res.loading && !res.data} />
          </div>

          <div className="order-4 md:order-none"><TimelineLegend services={serviceNames} /></div>

          {loadError ? <ErrorState message={loadError} onRetry={() => { res.reload(); equipment.reload(); operators.reload() }} />
            : !res.data || !equipment.data || !operators.data ? <Skeleton className="h-96 w-full rounded-lg" />
            : (
              <div className={cn('order-2 md:order-none', res.loading && 'opacity-60 transition-opacity')}>
                <Timeline days={days} equipment={equipment.data} operators={operators.data} reservations={reservations} onSelect={(r) => setSelectedId(r.booking)} />
                {reservations.length === 0 && <p className="mt-3 text-center text-sm text-ink-muted">Nothing is scheduled for {span === 1 ? 'this day' : 'these days'}. Schedule a pending request to see it appear here.</p>}
                <p className="mt-2 text-xs text-ink-muted sm:hidden">Swipe sideways to see the whole working day.</p>
              </div>
            )}
        </div>
      </div>

      <BookingDrawer bookingId={selectedId} onClose={() => setSelectedId(null)} refreshKey={refreshKey} actions={actions} />
      {actions.dialogs}
      <ConfirmDialog open={confirmAuto} onOpenChange={setConfirmAuto} tone="primary" loading={running} confirmLabel="Run allocation"
        title="Run automatic allocation?"
        description={`The scheduler will go through ${pendingCount} pending ${pendingCount === 1 ? 'request' : 'requests'} in the order they arrived and give each the earliest slot where the machines and an operator are free. Requests that cannot fit stay pending with a reason.`}
        onConfirm={runAuto} />
    </>
  )
}
