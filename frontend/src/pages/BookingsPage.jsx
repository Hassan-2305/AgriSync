import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CalendarCheck, CalendarClock, Plus, Search, X } from 'lucide-react'
import {
  Button, EmptyState, ErrorState, Input, PageHeader, Pagination, Panel, Select, SkeletonRows, StatusBadge, Table, TBody, Td, Th, THead, Tr, Tabs,
} from '../components/ui'
import { BookingActionMenu } from '../components/bookings/BookingActionMenu'
import { BookingDrawer } from '../components/bookings/BookingDrawer'
import { BookingFormDialog } from '../components/bookings/BookingFormDialog'
import { FollowUpsPanel } from '../components/followups/FollowUpsPanel'
import { useBookingActions } from '../components/bookings/useBookingActions'
import { formatQuantity } from '../components/bookings/bookingUtils'
import { useAsync } from '../hooks/useAsync'
import { useDebounce } from '../hooks/useDebounce'
import { useQuickAction } from '../hooks/useQuickAction'
import { useAuth } from '../services/auth'
import { getFarmer } from '../services/farmers'
import { listBookings } from '../services/bookings'
import { followUpSummary } from '../services/followups'
import { listServices } from '../services/serviceCatalog'
import { formatDate, formatDateTime, formatINR } from '../utils/format'
import { cn } from '../utils/cn'

const PAGE_SIZE = 20
const STATUSES = ['pending', 'scheduled', 'in_progress', 'completed', 'cancelled']
const TAB_LABELS = { '': 'All', pending: 'Pending', scheduled: 'Scheduled', in_progress: 'In progress', completed: 'Completed', cancelled: 'Cancelled' }

const Reference = ({ b }) => <span className="num inline-block rounded-md bg-forest-50 px-2 py-0.5 font-mono text-[13px] font-bold tracking-tight text-forest-700 ring-1 ring-inset ring-forest-200">{b.reference}</span>

const ACCENT = { pending: 'border-l-harvest', scheduled: 'border-l-info', in_progress: 'border-l-forest', completed: 'border-l-leaf', cancelled: 'border-l-stone-300' }

const WhenCell = ({ b }) => (
  <div className="num text-sm">
    <p>{formatDate(b.requested_date)}</p>
    {b.scheduled_start
      ? <p className="flex items-center gap-1 text-xs text-info"><CalendarClock className="h-3 w-3" aria-hidden />{formatDateTime(b.scheduled_start)}</p>
      : <p className="text-xs text-ink-faint">Requested</p>}
  </div>
)

export default function BookingsPage() {
  const { isManager } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const openId = searchParams.get('booking')
  const farmerId = searchParams.get('farmer')
  const showFollowups = isManager && searchParams.get('tab') === 'followups'

  const [search, setSearch] = useState(searchParams.get('search') ?? '')
  const [status, setStatus] = useState('')
  const [service, setService] = useState('')
  const [after, setAfter] = useState('')
  const [before, setBefore] = useState('')
  const [sort, setSort] = useState({ key: 'created_at', dir: 'desc' })
  const [page, setPage] = useState(1)
  const [formState, setFormState] = useState({ open: false, booking: null })
  const [refreshKey, setRefreshKey] = useState(0)
  const debouncedSearch = useDebounce(search)

  useEffect(() => { setPage(1) }, [debouncedSearch, status, service, after, before, farmerId, sort])

  // Filters shared by the list and the tab counts
  const filters = {
    search: debouncedSearch || undefined, farmer: farmerId || undefined, service: service || undefined,
    requested_after: after || undefined, requested_before: before || undefined,
  }
  const params = { ...filters, status: status || undefined, ordering: (sort.dir === 'desc' ? '-' : '') + sort.key, page, page_size: PAGE_SIZE }
  const { data, loading, error, reload } = useAsync(() => listBookings(params), [JSON.stringify(params), refreshKey])
  const { data: services } = useAsync(listServices)
  const { data: fuSummary } = useAsync(followUpSummary, [refreshKey], { enabled: isManager })
  const { data: farmer } = useAsync(() => getFarmer(farmerId), [farmerId], { enabled: !!farmerId })

  // One cheap request per status (page_size=1, we only read `count`)
  const { data: counts } = useAsync(async () => {
    const entries = await Promise.all(STATUSES.map((s) => listBookings({ ...filters, status: s, page_size: 1 }).then((d) => [s, d.count])))
    return Object.fromEntries(entries)
  }, [JSON.stringify(filters), refreshKey])
  const tabs = ['', ...STATUSES].map((value) => ({
    value, label: TAB_LABELS[value],
    count: counts ? (value ? counts[value] : Object.values(counts).reduce((a, b) => a + b, 0)) : undefined,
  }))

  const setParam = (key, value) => setSearchParams((p) => { const n = new URLSearchParams(p); value ? n.set(key, value) : n.delete(key); return n }, { replace: false })
  const refreshAll = () => setRefreshKey((k) => k + 1)
  const openForm = (booking = null) => setFormState({ open: true, booking })
  useQuickAction('new', () => openForm(), { when: isManager }) // palette: New booking
  const actions = useBookingActions({ onChanged: refreshAll, onEdit: openForm })

  const onSort = (key) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' }))
  const sortProps = { sort, onSort }
  const rows = data?.results ?? []
  const filtered = !!(debouncedSearch || farmerId || service || after || before || status)
  const clearFilters = () => { setSearch(''); setStatus(''); setService(''); setAfter(''); setBefore(''); setParam('farmer', null) }
  const menu = (b) => <BookingActionMenu booking={b} isManager={isManager} onAction={actions.run} />

  return (
    <>
      <PageHeader eyebrow="Operations" title="Bookings" description="Every request from first call to invoice. Schedule, start and complete jobs from here."
        actions={isManager && <Button variant="accent" icon={<Plus className="h-4 w-4" />} onClick={() => openForm()}>New booking</Button>} />

      {isManager && (
        <Tabs className="mb-4" value={showFollowups ? 'followups' : ''} onChange={(v) => setParam('tab', v)}
          tabs={[{ value: '', label: 'All bookings' }, { value: 'followups', label: 'Harvest follow-ups', count: fuSummary?.recommended }]} />
      )}

      {showFollowups ? <FollowUpsPanel onChanged={refreshAll} /> : (
      <Panel flush>
        <Tabs className="overflow-x-auto px-2" tabs={tabs} value={status} onChange={setStatus} />
        <div className="flex flex-col gap-3 border-b border-stone-200 p-3 md:flex-row md:flex-wrap md:items-center">
          <div className="relative md:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
            <Input aria-label="Search bookings" placeholder="Reference, farmer, phone, village" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select aria-label="Filter by service" className="md:w-52" value={service} onChange={(e) => setService(e.target.value)} placeholder="All services"
            options={(services ?? []).map((s) => ({ value: s.id, label: s.name }))} />
          <div className="grid grid-cols-2 gap-2 md:flex md:items-center">
            <Input type="date" aria-label="Requested on or after" value={after} max={before || undefined} onChange={(e) => setAfter(e.target.value)} className="md:w-40" />
            <Input type="date" aria-label="Requested on or before" value={before} min={after || undefined} onChange={(e) => setBefore(e.target.value)} className="md:w-40" />
          </div>
          {farmerId && (
            <button type="button" onClick={() => setParam('farmer', null)} className="flex h-9 items-center gap-1.5 self-start rounded bg-forest-50 px-3 text-xs font-semibold text-forest-700 ring-1 ring-inset ring-forest-200 hover:bg-forest-100">
              Farmer: {farmer?.name ?? '...'} <X className="h-3.5 w-3.5" aria-hidden /><span className="sr-only">Clear farmer filter</span>
            </button>
          )}
        </div>

        {loading && !data ? <SkeletonRows rows={8} /> : error ? <ErrorState message={error} onRetry={reload} /> : rows.length === 0 ? (
          <EmptyState icon={CalendarCheck} title={filtered ? 'No bookings match these filters' : 'No bookings yet'}
            description={filtered ? 'Try another status, date range or search term.' : 'Create the first booking to start scheduling jobs.'}
            action={filtered ? <Button variant="secondary" onClick={clearFilters}>Clear filters</Button> : isManager && <Button onClick={() => openForm()} icon={<Plus className="h-4 w-4" />}>New booking</Button>} />
        ) : (
          <div className={cn(loading && 'opacity-60 transition-opacity')}>
            <div className="hidden md:block">
              <Table>
                <THead>
                  <Tr>
                    <Th sortKey="created_at" {...sortProps}>Reference</Th><Th>Farmer</Th><Th>Service</Th>
                    <Th sortKey="requested_date" {...sortProps}>Requested / scheduled</Th>
                    <Th align="right">Quantity</Th><Th sortKey="estimated_amount" align="right" {...sortProps}>Estimate</Th><Th>Status</Th>
                    <Th className="relative w-12"><span className="sr-only">Actions</span></Th>
                  </Tr>
                </THead>
                <TBody>
                  {rows.map((b) => (
                    <Tr key={b.id} onClick={() => setParam('booking', b.id)}>
                      <Td><Reference b={b} /></Td>
                      <Td><p className="font-semibold">{b.farmer_name}</p><p className="text-xs text-ink-muted">{b.village_name}</p></Td>
                      <Td>{b.service_name}</Td>
                      <Td><WhenCell b={b} /></Td>
                      <Td numeric>{formatQuantity(b.quantity, b.billing_unit)}</Td>
                      <Td numeric className="font-display font-bold">{formatINR(b.estimated_amount)}</Td>
                      <Td><StatusBadge kind="booking" status={b.status} /></Td>
                      <Td onClick={(e) => e.stopPropagation()}>{menu(b)}</Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            </div>

            <ul className="divide-y divide-stone-200 md:hidden">
              {rows.map((b) => (
                <li key={b.id} className={cn('flex items-start gap-1 border-l-4 p-4', ACCENT[b.status])}>
                  <button type="button" onClick={() => setParam('booking', b.id)} className="min-w-0 flex-1 text-left">
                    <div className="flex items-center justify-between gap-2"><Reference b={b} /><StatusBadge kind="booking" status={b.status} /></div>
                    <p className="mt-2 truncate font-semibold">{b.farmer_name} <span className="font-normal text-ink-muted">- {b.village_name}</span></p>
                    <p className="truncate text-sm text-ink-soft">{b.service_name}</p>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div><p className="micro-label">When</p><div className="mt-0.5"><WhenCell b={b} /></div></div>
                      <div className="text-right"><p className="micro-label">Estimate</p><p className="num mt-0.5 text-sm font-semibold">{formatINR(b.estimated_amount)}</p><p className="num text-xs text-ink-muted">{formatQuantity(b.quantity, b.billing_unit)}</p></div>
                    </div>
                  </button>
                  {menu(b)}
                </li>
              ))}
            </ul>
            <Pagination page={page} count={data.count} pageSize={PAGE_SIZE} onPageChange={setPage} />
          </div>
        )}
      </Panel>
      )}

      {services && (
        <BookingFormDialog open={formState.open} onOpenChange={(o) => setFormState((s) => ({ ...s, open: o }))} booking={formState.booking}
          services={services} onSaved={refreshAll} />
      )}
      <BookingDrawer bookingId={openId ? Number(openId) : null} onClose={() => setParam('booking', null)} refreshKey={refreshKey} actions={actions} />
      {actions.dialogs}
    </>
  )
}
