import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { ArrowRightCircle, Inbox, MapPin, MoreHorizontal, Phone, PhoneMissed, Plus, Search, X } from 'lucide-react'
import {
  Badge, Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, EmptyState, ErrorState, Furrow,
  Input, PageHeader, Pagination, Panel, Select, SkeletonRows, Tabs,
} from '../components/ui'
import { RequestFormDialog } from '../components/crm/RequestFormDialog'
import { ConvertDialog } from '../components/crm/ConvertDialog'
import { RequestDrawer } from '../components/crm/RequestDrawer'
import { ConfirmationMessageDialog } from '../components/crm/ConfirmationMessage'
import { GroupsPanel } from '../components/crm/GroupsPanel'
import { REQUEST_STATUS, REQUEST_STATUS_ORDER, RequestStatusBadge, SOURCES, SourceIcon } from '../components/crm/meta'
import { useAsync } from '../hooks/useAsync'
import { useDebounce } from '../hooks/useDebounce'
import { useQuickAction } from '../hooks/useQuickAction'
import { listRequests, requestCounts, setRequestStatus } from '../services/crm'
import { listServices } from '../services/serviceCatalog'
import { listVillages } from '../services/villages'
import { errorMessage } from '../utils/errors'
import { formatDate, formatRelative } from '../utils/format'
import { cn } from '../utils/cn'

const PAGE_SIZE = 20

function RequestRow({ r, onOpen, onConvert, onStatus }) {
  const converted = r.status === 'converted'
  const summary = [r.service_name, r.quantity ? `${r.quantity} ${r.quantity_unit}` : null, r.required_date ? `needed ${formatDate(r.required_date)}` : null].filter(Boolean).join(' - ')
  return (
    <li className={cn('group/row relative flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-stone-50 focus-within:bg-stone-50', r.source === 'missed_call' && r.status === 'new' && 'bg-danger-soft/40')}>
      <SourceIcon source={r.source} />
      <button type="button" onClick={() => onOpen(r)} className="min-w-0 flex-1 text-left after:absolute after:inset-0 after:content-['']" aria-label={`Open request from ${r.caller_name || r.phone || 'unknown caller'}`}>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="truncate font-semibold text-ink">{r.caller_name || (r.source === 'missed_call' ? 'Missed call' : 'Unknown caller')}</span>
          {r.phone && <span className="num text-sm text-ink-muted">{r.phone}</span>}
          {!r.farmer && r.phone && <Badge className="!py-0">New contact</Badge>}
        </p>
        <p className="mt-0.5 truncate text-sm text-ink-soft">{summary || (r.source === 'missed_call' ? 'No details yet: call back to find out what is needed' : 'No service chosen yet')}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-ink-muted">
          {r.village_name && <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" aria-hidden />{r.village_name}</span>}
          {r.group_name && <span>{r.group_name}</span>}
          <span>{formatRelative(r.created_at)}</span>
          {converted && r.booking_reference && <span className="num font-semibold text-success">{r.booking_reference}</span>}
        </p>
      </button>
      <div className="relative z-10 flex shrink-0 flex-col items-end gap-2 sm:flex-row sm:items-center">
        <RequestStatusBadge status={r.status} />
        {!converted && <Button size="sm" className="hidden sm:inline-flex" onClick={() => onConvert(r)}>Convert</Button>}
        <DropdownMenu>
          <DropdownMenuTrigger className="flex h-10 w-10 items-center justify-center rounded-md text-ink-muted hover:bg-stone-200/70" aria-label="Request actions"><MoreHorizontal className="h-4 w-4" /></DropdownMenuTrigger>
          <DropdownMenuContent>
            {!converted && <DropdownMenuItem icon={<ArrowRightCircle />} onSelect={() => onConvert(r)}>Convert to booking</DropdownMenuItem>}
            {r.phone && <DropdownMenuItem icon={<Phone />} onSelect={() => { window.location.href = `tel:${r.phone}` }}>Call {r.phone}</DropdownMenuItem>}
            {!converted && REQUEST_STATUS_ORDER.filter((s) => s !== 'converted' && s !== r.status).map((s) => (
              <DropdownMenuItem key={s} onSelect={() => onStatus(r, s)}>Mark {REQUEST_STATUS[s].label.toLowerCase()}</DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  )
}

export default function InboxPage() {
  const [tab, setTab] = useState('requests')
  const [status, setStatus] = useState('open')
  const [source, setSource] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [formOpen, setFormOpen] = useState(false)
  const [openId, setOpenId] = useState(null)
  const [convertReq, setConvertReq] = useState(null)
  const [messageFor, setMessageFor] = useState(null)
  const dsearch = useDebounce(search)
  useQuickAction('new', () => setFormOpen(true)) // palette: Log a request

  useEffect(() => { setPage(1) }, [status, source, dsearch])
  // "n" opens the capture form from anywhere on the page (when not typing).
  useEffect(() => {
    const onKey = (e) => {
      const t = e.target
      if (e.key.toLowerCase() !== 'n' || e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable || document.querySelector('[role=dialog]')) return
      e.preventDefault(); setFormOpen(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const params = {
    status: status === 'open' || status === 'all' ? undefined : status, open: status === 'open' ? true : undefined,
    source: source || undefined, search: dsearch || undefined, page, page_size: PAGE_SIZE, ordering: status === 'open' ? 'created_at' : '-created_at',
  }
  const { data, loading, error, reload } = useAsync(() => listRequests(params), [JSON.stringify(params)])
  const { data: counts, reload: reloadCounts } = useAsync(requestCounts)
  const { data: villages } = useAsync(listVillages)
  const { data: services } = useAsync(listServices)
  const refresh = () => { reload({ silent: true }); reloadCounts({ silent: true }) }

  const changeStatus = async (r, s) => {
    try { await setRequestStatus(r.id, s); toast.success(`Marked ${REQUEST_STATUS[s].label.toLowerCase()}`); refresh() } catch (err) { toast.error(errorMessage(err)) }
  }
  const by = counts?.by_status ?? {}
  const rows = data?.results ?? []
  const chips = [{ key: 'open', label: 'Needs action', n: counts ? by.new + by.follow_up + by.contacted : undefined }, ...REQUEST_STATUS_ORDER.map((s) => ({ key: s, label: REQUEST_STATUS[s].label, n: by[s] })), { key: 'all', label: 'All', n: counts?.total }]
  const filtered = !!(source || dsearch)

  return (
    <>
      <PageHeader eyebrow="Customers" title="Request inbox" description="Every call, missed call and message in one place, so no request is lost between the phone and the schedule."
        actions={<Button variant="accent" icon={<Plus className="h-4 w-4" />} onClick={() => setFormOpen(true)} title="Shortcut: N">Log request</Button>} />
      <Tabs tabs={[{ value: 'requests', label: 'Requests', count: counts?.total }, { value: 'groups', label: 'Farmer groups' }]} value={tab} onChange={setTab} className="mb-4" />

      {tab === 'groups' ? <GroupsPanel villages={villages} services={services} /> : (
        <Panel flush className="overflow-hidden">
          {counts?.open_missed_calls > 0 && (
            <div className="relative flex items-center gap-3 overflow-hidden border-b border-danger-border bg-danger-soft px-4 py-3 text-sm text-danger">
              <PhoneMissed className="h-4 w-4 shrink-0" aria-hidden />
              <p className="flex-1 font-medium"><strong>{counts.open_missed_calls}</strong> missed {counts.open_missed_calls === 1 ? 'call is' : 'calls are'} waiting for a call back.</p>
              <Button size="sm" variant="secondary" onClick={() => { setStatus('open'); setSource('missed_call') }}>Show</Button>
            </div>
          )}
          <div className="relative border-b border-stone-200 bg-gradient-to-br from-forest-50 via-white to-white">
            <Furrow className="text-forest/10" lines={6} />
            <div role="tablist" aria-label="Filter by status" className="thin-scroll relative flex gap-2 overflow-x-auto px-3 py-3">
              {chips.map((c) => (
                <button key={c.key} role="tab" aria-selected={status === c.key} type="button" onClick={() => setStatus(c.key)}
                  className={cn('inline-flex h-10 shrink-0 items-center gap-2 rounded-md border px-3.5 text-sm font-semibold transition-colors',
                    status === c.key ? 'border-forest bg-forest text-white' : 'border-stone-300 bg-white text-ink-soft hover:border-stone-400')}>
                  {c.label}<span className={cn('num rounded-full px-1.5 text-[11px] font-bold leading-5', status === c.key ? 'bg-white/20' : 'bg-stone-200/80')}>{c.n ?? '-'}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-3 border-b border-stone-200 p-3 md:flex-row md:items-center">
            <div className="relative md:w-80"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
              <Input aria-label="Search requests" placeholder="Search name, phone, village" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
            <Select aria-label="Filter by source" className="md:w-52" value={source} onChange={(e) => setSource(e.target.value)} placeholder="All sources" options={Object.entries(SOURCES).map(([v, m]) => ({ value: v, label: m.label }))} />
            {filtered && <button type="button" onClick={() => { setSearch(''); setSource('') }} className="inline-flex h-10 items-center gap-1 self-start rounded-md px-2 text-xs font-semibold text-ink-muted hover:text-ink"><X className="h-3.5 w-3.5" aria-hidden />Clear filters</button>}
            <p className="hidden text-xs text-ink-muted md:ml-auto md:block">Press <kbd className="rounded border border-stone-300 bg-white px-1.5 py-0.5 font-sans text-[11px] font-semibold">N</kbd> to log a request</p>
          </div>

          {loading && !data ? <SkeletonRows /> : error ? <ErrorState message={error} onRetry={reload} /> : rows.length === 0 ? (
            <EmptyState icon={Inbox} title={filtered ? 'No requests match' : status === 'open' ? 'Inbox is clear' : 'Nothing here'} description={filtered ? 'Try another source or search.' : status === 'open' ? 'Every request has been handled or converted. New calls will appear here.' : 'Requests in this state will be listed here.'}
              action={<Button onClick={() => setFormOpen(true)} icon={<Plus className="h-4 w-4" />}>Log request</Button>} />
          ) : (
            <div className={cn(loading && 'opacity-60 transition-opacity')}>
              <ul className="divide-y divide-stone-200">{rows.map((r) => <RequestRow key={r.id} r={r} onOpen={(x) => setOpenId(x.id)} onConvert={setConvertReq} onStatus={changeStatus} />)}</ul>
              <Pagination page={page} count={data.count} pageSize={PAGE_SIZE} onPageChange={setPage} />
            </div>
          )}
        </Panel>
      )}

      <RequestFormDialog open={formOpen} onOpenChange={setFormOpen} villages={villages} services={services} onSaved={refresh} />
      <RequestDrawer requestId={openId} onClose={() => setOpenId(null)} onChanged={refresh} onConvert={(r) => setConvertReq(r)} />
      <ConvertDialog request={convertReq} services={services} open={!!convertReq} onOpenChange={(o) => !o && setConvertReq(null)} onConverted={refresh} onMessage={setMessageFor} />
      <ConfirmationMessageDialog bookingId={messageFor} open={!!messageFor} onOpenChange={(o) => !o && setMessageFor(null)} />
    </>
  )
}
