import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Plane, SlidersHorizontal, Sparkles, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button, ConfirmDialog, Dialog, ErrorState, Input, KpiStat, PageHeader, Select, Skeleton } from '../components/ui'
import { BookingDrawer } from '../components/bookings/BookingDrawer'
import { useBookingActions } from '../components/bookings/useBookingActions'
import { AllocationResult } from '../components/scheduling/AllocationResult'
import { AutopilotPanel } from '../components/scheduling/AutopilotPanel'
import { ExplanationPanel } from '../components/scheduling/ExplanationPanel'
import { JobDrawer } from '../components/scheduling/JobDrawer'
import { MoveDialog } from '../components/scheduling/MoveDialog'
import { PendingQueue } from '../components/scheduling/PendingQueue'
import { PlanReviewDialog } from '../components/scheduling/PlanReviewDialog'
import { AutopilotSettingsDialog, LeaveDialog } from '../components/scheduling/SettingsDialogs'
import { Timeline } from '../components/scheduling/Timeline'
import { TimelineLegend } from '../components/scheduling/TimelineLegend'
import { addDays, dayLabel, daysBetween, istDateKey, summarise } from '../components/scheduling/timelineUtils'
import { useAsync } from '../hooks/useAsync'
import { useQuickAction } from '../hooks/useQuickAction'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { useAuth } from '../services/auth'
import { listEquipment } from '../services/equipment'
import { listOperators } from '../services/operators'
import { autoAllocate, getAutopilot, getBoard } from '../services/scheduling'
import { errorMessage } from '../utils/errors'
import { formatNumber, todayISO } from '../utils/format'
import { EQUIPMENT_CATEGORIES } from '../utils/constants'
import { cn } from '../utils/cn'

const SPANS = [{ value: 1, label: 'Day' }, { value: 7, label: 'Week' }]

export default function SchedulingPage() {
  const { isManager } = useAuth()
  const isWide = useMediaQuery('(min-width: 1280px)')
  const [date, setDate] = useState(todayISO())
  const [span, setSpan] = useState(1)
  const [queueOpen, setQueueOpen] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [selectedId, setSelectedId] = useState(null)
  const [job, setJob] = useState(null)
  const [moveTarget, setMoveTarget] = useState(null)
  const [review, setReview] = useState({ open: false, ids: undefined })
  const [explain, setExplain] = useState(null)
  const [confirmAuto, setConfirmAuto] = useState(false)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const [busyRec, setBusyRec] = useState(null)
  const [filters, setFilters] = useState({ group: '', village: '', operator: '' })

  const days = useMemo(() => Array.from({ length: span }, (_, i) => addDays(date, i)), [date, span])
  const refresh = () => setRefreshKey((k) => k + 1)

  const board = useAsync(() => getBoard({ date_from: days[0], date_to: days[days.length - 1] }), [days[0], span, refreshKey])
  const equipment = useAsync(listEquipment, [refreshKey])
  const operators = useAsync(listOperators, [refreshKey])
  const autopilot = useAsync(getAutopilot, [refreshKey], { enabled: isManager })
  const actions = useBookingActions({ onChanged: refresh })

  const reservations = board.data?.reservations ?? []
  const travel = board.data?.travel ?? []
  const leaves = board.data?.leaves ?? []
  const conflicts = board.data?.conflicts ?? []
  const queueAll = board.data?.queue
  const queue = useMemo(() => (queueAll ?? []).filter((b) => !filters.village || b.village_name === filters.village), [queueAll, filters.village])

  const stats = useMemo(() => summarise(reservations, days, equipment.data ?? []), [reservations, days, equipment.data])
  const conflictMap = useMemo(() => new Map(conflicts.map((c) => [`${c.booking}:${c.resource_type}${c.resource_id}`, c.reason])), [conflicts])
  const conflictFor = (r) => conflictMap.get(`${r.booking}:${r.resource_type}${r.equipment ?? r.operator}`)
  const totalConflicts = stats.conflicts + conflicts.filter((c) => c.resource_type === 'operator').length

  const serviceNames = useMemo(() => [...new Set(reservations.map((r) => r.service_name))].sort(), [reservations])
  const villages = useMemo(() => [...new Set([...reservations.map((r) => r.village_name), ...(queueAll ?? []).map((b) => b.village_name)])].sort(), [reservations, queueAll])
  const operatorBookings = useMemo(() => new Set(filters.operator ? reservations.filter((r) => String(r.operator) === filters.operator).map((r) => r.booking) : []), [reservations, filters.operator])
  const isDim = (r) => (!!filters.village && r.village_name !== filters.village) || (!!filters.operator && !operatorBookings.has(r.booking))

  const loadError = board.error || equipment.error || operators.error
  const pendingCount = queueAll?.length ?? 0
  // palette: Run auto-allocate (opens the usual confirmation; says so if nothing is waiting)
  useQuickAction('allocate', () => (pendingCount > 0 ? setConfirmAuto(true) : toast.info('No pending requests to allocate right now.')), { when: isManager && !!queueAll })
  const loading = !board.data || !equipment.data || !operators.data

  const showDate = (iso) => {
    const day = istDateKey(iso)
    if (daysBetween(days[0], day) < 0 || daysBetween(days[0], day) >= span) setDate(day)
  }
  const onScheduled = (_booking, scheduled) => { refresh(); if (scheduled?.scheduled_start) showDate(scheduled.scheduled_start) }

  const runAuto = async () => {
    setRunning(true)
    try {
      const out = await autoAllocate()
      setResult(out); setConfirmAuto(false); refresh()
      if (out.scheduled > 0) toast.success(`${out.scheduled} of ${out.total} bookings scheduled`)
      else toast.info(out.total ? 'No booking could be scheduled. See the reasons below.' : 'There were no pending bookings.')
    } catch (err) { toast.error(errorMessage(err)) } finally { setRunning(false) }
  }

  // Click on a block: the job card (with travel estimate and the move action).
  const openJob = (r) => setJob({
    reservation: r,
    siblings: reservations.filter((x) => x.booking === r.booking),
    travel: travel.find((t) => t.booking === r.booking && t.resource_type === r.resource_type && t.resource_id === (r.equipment ?? r.operator)),
  })

  // Drag and drop: build the proposed move and let the backend validate it in the dialog before anything is saved.
  const onDropMove = ({ reservation: r, start, target }) => {
    const sibs = reservations.filter((x) => x.booking === r.booking)
    const same = r.resource_type === target.type && (r.equipment ?? r.operator) === target.id
    const move = { booking: r.booking, reference: r.booking_reference, farmer_name: r.farmer_name, start }
    if (!same && target.type === 'equipment') move.equipment_ids = sibs.filter((x) => x.equipment).map((x) => (x.id === r.id ? target.id : x.equipment))
    if (!same && target.type === 'operator') move.operator_id = target.id
    setMoveTarget(move)
  }

  const onAutopilotAction = async (rec) => {
    const a = rec.action
    if (a.type === 'preview') setReview({ open: true, ids: undefined })
    else if (a.type === 'open_booking') setSelectedId(rec.booking)
    else if (a.type === 'reschedule') setMoveTarget({ booking: a.booking, reference: rec.reference, farmer_name: rec.title, start: a.start, equipment_ids: a.equipment_ids, operator_id: a.operator_id })
    else if (a.type === 'allocate_one') {
      setBusyRec(rec.id)
      try {
        const out = await autoAllocate([rec.booking])
        refresh()
        const r = out.results[0]
        if (r?.scheduled) { toast.success(r.message); showDate(r.start) } else toast.warning(r?.message ?? 'Could not schedule')
        if (r?.explanation) setExplain({ booking: { reference: r.reference, farmer_name: r.farmer_name }, message: r.message, explanation: r.explanation, failed: !r.scheduled })
      } catch (err) { toast.error(errorMessage(err)) } finally { setBusyRec(null) }
    }
  }

  const shift = (n) => setDate((d) => addDays(d, n * span))
  const isToday = date === todayISO()
  const title = span === 1 ? dayLabel(date, 'EEEE, d MMMM yyyy') : `${dayLabel(days[0], 'd MMM')} - ${dayLabel(days[days.length - 1], 'd MMM yyyy')}`
  const setFilter = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }))
  const groupOptions = [...Object.entries(EQUIPMENT_CATEGORIES).map(([value, label]) => ({ value, label })), { value: 'operators', label: 'Operators' }]

  return (
    <>
      <PageHeader eyebrow="KrishiFlow Autopilot" title="Dispatch" description="Who gets which machine and operator, and when. Every recommendation explains itself: the fair queue, estimated travel, and why other options were ruled out."
        actions={isManager && (
          <>
            <Button variant="ghost" size="icon" aria-label="Operator leave" onClick={() => setLeaveOpen(true)}><Plane className="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon" aria-label="Autopilot preferences" onClick={() => setSettingsOpen(true)}><SlidersHorizontal className="h-4 w-4" /></Button>
            <Button variant="secondary" icon={<Wand2 className="h-4 w-4" />} disabled={pendingCount === 0} onClick={() => setConfirmAuto(true)}>Allocate all now</Button>
            <Button variant="accent" icon={<Sparkles className="h-4 w-4" />} disabled={pendingCount === 0} onClick={() => setReview({ open: true, ids: undefined })}>Preview Autopilot plan</Button>
          </>
        )} />

      <div className="grid items-start gap-6 xl:grid-cols-[22rem_minmax(0,1fr)]">
        {isManager && (
          <PendingQueue bookings={queue} loading={board.loading && !queueAll} error={board.error} onRetry={board.reload} isManager={isManager}
            collapsible={!isWide} expanded={isWide || queueOpen} onToggle={() => setQueueOpen((o) => !o)} date={date}
            onScheduled={onScheduled} onOpen={(b) => setSelectedId(b.id)} onExplain={setExplain} />
        )}

        <div className={cn('flex min-w-0 flex-col gap-4', !isManager && 'xl:col-span-2')}>
          {isManager && <AutopilotPanel data={autopilot.data} loading={autopilot.loading} error={autopilot.error} onReload={() => autopilot.reload()} onAction={onAutopilotAction} busyId={busyRec} />}
          {result && <AllocationResult result={result} onDismiss={() => setResult(null)} onShowDate={setDate} />}

          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-stone-200 bg-white p-2.5 shadow-[0_1px_2px_rgba(32,41,35,0.04)]">
            <div className="flex items-center gap-1 rounded-md bg-stone-100 p-0.5">
              <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Previous" onClick={() => shift(-1)}><ChevronLeft className="h-4 w-4" /></Button>
              <Button variant="secondary" size="sm" onClick={() => setDate(todayISO())} disabled={isToday && span === 1}>Today</Button>
              <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Next" onClick={() => shift(1)}><ChevronRight className="h-4 w-4" /></Button>
            </div>
            <div className="num order-last min-w-0 basis-full sm:order-none sm:basis-auto sm:flex-1">
              <p className="micro-label flex items-center gap-2">{span === 1 ? dayLabel(date, 'EEEE') : 'Week view'}{isToday && span === 1 && <span className="rounded-full bg-leaf-100 px-2 py-px text-[10px] font-bold normal-case tracking-normal text-leaf-600">Today</span>}</p>
              <h2 className="truncate font-display text-xl font-extrabold leading-tight tracking-tight">{span === 1 ? dayLabel(date, 'd MMMM yyyy') : title}</h2>
            </div>
            <Input type="date" aria-label="Go to date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-40" />
            <div role="group" aria-label="View" className="flex rounded-md bg-stone-100 p-0.5">
              {SPANS.map((s) => (
                <button key={s.value} type="button" aria-pressed={span === s.value} onClick={() => setSpan(s.value)}
                  className={cn('h-9 rounded px-3 text-xs font-semibold transition-[background-color,box-shadow,color] duration-150', span === s.value ? 'bg-white text-ink shadow-sm ring-1 ring-stone-200' : 'text-ink-muted hover:text-ink')}>{s.label}</button>
              ))}
            </div>
            <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-3 sm:[&>*]:min-w-0">
              <Select aria-label="Filter by equipment group" value={filters.group} onChange={setFilter('group')} placeholder="All equipment and operators" options={groupOptions} />
              <Select aria-label="Filter by village" value={filters.village} onChange={setFilter('village')} placeholder="All villages" options={villages.map((v) => ({ value: v, label: v }))} />
              <Select aria-label="Filter by operator" value={filters.operator} onChange={setFilter('operator')} placeholder="All operators" options={(operators.data ?? []).filter((o) => o.is_active).map((o) => ({ value: String(o.id), label: o.name }))} />
            </div>
          </div>

          <div className="order-3 grid grid-cols-2 overflow-hidden rounded-lg border border-stone-200 bg-white md:order-none md:grid-cols-4 md:divide-x md:divide-stone-200 max-md:[&>*:nth-child(n+3)]:border-t max-md:[&>*:nth-child(even)]:border-l max-md:[&>*]:border-stone-200 [&>*]:p-4">
            <KpiStat label="Jobs on the board" value={loading ? '-' : stats.jobs} loading={loading} />
            <KpiStat label="Machine hours booked" value={`${formatNumber(stats.machineHours)} h`} loading={loading} />
            <div>
              <KpiStat label="Machine utilisation" value={`${stats.utilisation}%`} hint={`${stats.usable} machines in service`} loading={loading} />
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-stone-200" role="progressbar" aria-label="Machine utilisation" aria-valuemin={0} aria-valuemax={100} aria-valuenow={stats.utilisation}><div className="h-full rounded-full bg-gradient-to-r from-leaf to-forest-400 transition-[width] duration-200" style={{ width: `${Math.min(100, stats.utilisation)}%` }} /></div>
            </div>
            <KpiStat label="Conflicts" value={totalConflicts} tone={totalConflicts ? 'danger' : 'success'} hint={totalConflicts ? 'Booked on a machine or operator that is unavailable' : 'All clear'} loading={loading} />
          </div>

          <div className="order-4 md:order-none"><TimelineLegend services={serviceNames} /></div>

          {loadError ? <ErrorState message={loadError} onRetry={() => { board.reload(); equipment.reload(); operators.reload() }} />
            : loading ? <Skeleton className="h-96 w-full rounded-lg" />
            : (
              <div className={cn('order-2 md:order-none', board.loading && 'opacity-60 transition-opacity')}>
                <Timeline days={days} equipment={equipment.data} operators={operators.data} reservations={reservations} travel={travel} leaves={leaves}
                  onSelect={openJob} canMove={isManager} onDropMove={onDropMove} conflictFor={conflictFor} isDim={isDim}
                  groupFilter={filters.group} operatorFilter={filters.operator} />
                {reservations.length === 0 && <p className="mt-3 text-center text-sm text-ink-muted">Nothing is scheduled for {span === 1 ? 'this day' : 'these days'}. Preview the Autopilot plan to fill the board from the pending queue.</p>}
                <p className="mt-2 text-xs text-ink-muted sm:hidden">Swipe sideways to see the whole working day.</p>
              </div>
            )}
        </div>
      </div>

      <JobDrawer job={job} onClose={() => setJob(null)} isManager={isManager} onOpenBooking={(id) => { setJob(null); setSelectedId(id) }}
        onReschedule={(j) => { const r = j.reservation; setJob(null); setMoveTarget({ booking: r.booking, reference: r.booking_reference, farmer_name: r.farmer_name, start: r.start }) }} />
      <MoveDialog target={moveTarget} onClose={() => setMoveTarget(null)} onMoved={(res) => { refresh(); showDate(res.start) }} />
      <PlanReviewDialog open={review.open} bookingIds={review.ids} onClose={() => setReview({ open: false, ids: undefined })} onApplied={refresh} onShowDate={showDate} />
      <AutopilotSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} onSaved={refresh} />
      <LeaveDialog open={leaveOpen} onClose={() => setLeaveOpen(false)} operators={operators.data} onChanged={refresh} />
      <Dialog open={!!explain} onOpenChange={(o) => !o && setExplain(null)} size="lg" title={explain?.failed ? 'Why this could not be scheduled' : 'Why this slot'}
        description={explain ? `${explain.booking.reference} - ${explain.booking.farmer_name}` : ''} footer={<Button onClick={() => setExplain(null)}>Close</Button>}>
        {explain && <><p className="mb-3 text-sm font-semibold text-ink">{explain.message}</p><ExplanationPanel explanation={explain.explanation} /></>}
      </Dialog>

      <BookingDrawer bookingId={selectedId} onClose={() => setSelectedId(null)} refreshKey={refreshKey} actions={actions} />
      {actions.dialogs}
      <ConfirmDialog open={confirmAuto} onOpenChange={setConfirmAuto} tone="primary" loading={running} confirmLabel="Allocate all"
        title="Allocate all pending requests now?"
        description={`This books immediately, without a review step: ${pendingCount} pending ${pendingCount === 1 ? 'request' : 'requests'} in queue order (urgency first, then arrival order). Prefer "Preview Autopilot plan" to see the reasoning first.`}
        onConfirm={runAuto} />
    </>
  )
}
