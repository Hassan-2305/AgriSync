import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Eye, MapPin, MoreHorizontal, Pencil, Plus, Power, Search, Users, X } from 'lucide-react'
import {
  Badge, Button, ConfirmDialog, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, EmptyState, ErrorState,
  Input, PageHeader, Pagination, Panel, Select, SkeletonRows, Table, TBody, Td, Th, THead, Tr,
} from '../components/ui'
import { FarmerFormDialog } from '../components/farmers/FarmerFormDialog'
import { FarmerDrawer } from '../components/farmers/FarmerDrawer'
import { FarmerIdentity } from '../components/farmers/FarmerIdentity'
import { LandArea } from '../components/farmers/LandArea'
import { DuesPill } from '../components/farmers/DuesPill'
import { Furrow } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { useDebounce } from '../hooks/useDebounce'
import { useAuth } from '../services/auth'
import { deactivateFarmer, listFarmers, reactivateFarmer } from '../services/farmers'
import { listLandUnits, listVillages } from '../services/villages'
import { errorMessage } from '../utils/errors'
import { formatINR, formatNumber } from '../utils/format'
import { cn } from '../utils/cn'

const PAGE_SIZE = 20
const STATUS_FILTERS = [{ value: 'true', label: 'Active' }, { value: 'false', label: 'Inactive' }, { value: '', label: 'All' }]

function RowActions({ farmer, isManager, onView, onEdit, onToggle }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex h-10 w-10 items-center justify-center rounded-md text-ink-muted hover:bg-stone-200/70" aria-label={`Actions for ${farmer.name}`}>
        <MoreHorizontal className="h-4 w-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem icon={<Eye />} onSelect={() => onView(farmer)}>View profile</DropdownMenuItem>
        {isManager && <DropdownMenuItem icon={<Pencil />} onSelect={() => onEdit(farmer)}>Edit</DropdownMenuItem>}
        {isManager && <DropdownMenuItem icon={<Power />} danger={farmer.is_active} onSelect={() => onToggle(farmer)}>{farmer.is_active ? 'Deactivate' : 'Reactivate'}</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Stat({ label, value, hint, tone }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <p className="micro-label">{label}</p>
      <p className={cn('font-kpi mt-1 truncate text-2xl leading-none', tone === 'danger' ? 'text-danger' : 'text-ink')}>{value}</p>
      <p className="mt-1.5 truncate text-xs text-ink-muted">{hint}</p>
    </div>
  )
}

export default function FarmersPage() {
  const { isManager } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const openId = searchParams.get('farmer')

  const [search, setSearch] = useState('')
  const [village, setVillage] = useState(searchParams.get('village') ?? '')
  const [active, setActive] = useState('true')
  const [sort, setSort] = useState({ key: 'name', dir: 'asc' })
  const [page, setPage] = useState(1)
  const [formState, setFormState] = useState({ open: false, farmer: null })
  const [toggleTarget, setToggleTarget] = useState(null)
  const [toggling, setToggling] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const debouncedSearch = useDebounce(search)

  useEffect(() => { setPage(1) }, [debouncedSearch, village, active, sort])

  const params = {
    search: debouncedSearch || undefined, village: village || undefined, is_active: active || undefined,
    ordering: (sort.dir === 'desc' ? '-' : '') + sort.key, page, page_size: PAGE_SIZE,
  }
  const { data, loading, error, reload } = useAsync(() => listFarmers(params), [JSON.stringify(params)])
  const { data: villages } = useAsync(listVillages)
  const { data: landUnits } = useAsync(listLandUnits)

  const onSort = (key) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'name' ? 'asc' : 'desc' }))
  const navigate = useNavigate()
  const openFarmer = (f) => navigate(`/farmers/${f.id}`)  // full CRM profile page
  const closeFarmer = () => setSearchParams({})
  const refreshAll = () => { reload({ silent: true }); setRefreshKey((k) => k + 1) }
  const openForm = (farmer = null) => setFormState({ open: true, farmer })

  const confirmToggle = async () => {
    setToggling(true)
    try {
      await (toggleTarget.is_active ? deactivateFarmer : reactivateFarmer)(toggleTarget.id)
      toast.success(toggleTarget.is_active ? `${toggleTarget.name} deactivated` : `${toggleTarget.name} reactivated`)
      setToggleTarget(null)
      refreshAll()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setToggling(false)
    }
  }

  const rows = data?.results ?? []
  const filtered = !!(debouncedSearch || village || active !== 'true')
  const sortProps = { sort, onSort }
  const pageAcres = rows.reduce((t, f) => t + (Number(f.area_acres) || 0), 0)
  const pageDues = rows.reduce((t, f) => t + (Number(f.outstanding) || 0), 0)
  const owing = rows.filter((f) => f.outstanding > 0).length
  const maxAcres = Math.max(20, ...rows.map((f) => Number(f.area_acres) || 0))

  return (
    <>
      <PageHeader eyebrow="Fleet & people" title="Farmers" description="Everyone the business serves: contact, land, booking history and what they owe."
        actions={isManager && <Button variant="accent" icon={<Plus className="h-4 w-4" />} onClick={() => openForm()}>Add farmer</Button>} />

      <Panel flush className="overflow-hidden">
        <div className="relative grid grid-cols-2 divide-x divide-stone-200 border-b border-stone-200 bg-gradient-to-br from-forest-50 via-white to-white md:grid-cols-4">
          <Furrow className="text-forest/10" lines={8} />
          <Stat label={filtered ? 'Matching farmers' : active === 'true' ? 'Active farmers' : 'Farmers'} value={data ? formatNumber(data.count) : '-'} hint="across all villages" />
          <Stat label="Land on this page" value={data ? `${formatNumber(pageAcres)} ac` : '-'} hint={`${rows.length} farmers listed`} />
          <Stat label="Dues on this page" value={data ? formatINR(pageDues) : '-'} hint={owing ? `${owing} farmer${owing === 1 ? '' : 's'} owe` : 'all settled'} tone={pageDues > 0 ? 'danger' : undefined} />
          <Stat label="Page" value={data ? `${page} / ${Math.max(1, Math.ceil(data.count / PAGE_SIZE))}` : '-'} hint={`${PAGE_SIZE} per page, sorted by ${sort.key.replace('_', ' ')}`} />
        </div>
        <div className="flex flex-col gap-3 border-b border-stone-200 p-3 md:flex-row md:items-center">
          <div className="relative md:w-80">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
            <Input aria-label="Search farmers by name or phone" placeholder="Search name or phone" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select aria-label="Filter by village" className="md:w-52" value={village} onChange={(e) => setVillage(e.target.value)} placeholder="All villages" options={(villages ?? []).map((v) => ({ value: v.id, label: v.name }))} />
          {filtered && <button type="button" onClick={() => { setSearch(''); setVillage(''); setActive('true') }} className="inline-flex h-10 items-center gap-1 self-start rounded-md px-2 text-xs font-semibold text-ink-muted transition-colors hover:text-ink md:self-auto"><X className="h-3.5 w-3.5" aria-hidden />Clear filters</button>}
          <div role="group" aria-label="Status filter" className="flex rounded-md border border-stone-300 bg-stone-100 p-0.5 md:ml-auto">
            {STATUS_FILTERS.map((f) => (
              <button key={f.label} type="button" aria-pressed={active === f.value} onClick={() => setActive(f.value)}
                className={cn('h-9 flex-1 rounded px-3 text-xs font-semibold transition-colors md:flex-none', active === f.value ? 'bg-white text-ink shadow-sm' : 'text-ink-muted hover:text-ink')}>{f.label}</button>
            ))}
          </div>
        </div>

        {loading && !data ? <SkeletonRows /> : error ? <ErrorState message={error} onRetry={reload} /> : rows.length === 0 ? (
          <EmptyState icon={Users} title={filtered ? 'No farmers match these filters' : 'No farmers yet'} description={filtered ? 'Try a different name, village or status.' : 'Add your first farmer to start taking bookings.'}
            action={!filtered && isManager && <Button onClick={() => openForm()} icon={<Plus className="h-4 w-4" />}>Add farmer</Button>} />
        ) : (
          <div className={cn(loading && 'opacity-60 transition-opacity')}>
            <div className="hidden md:block">
              <Table>
                <THead>
                  <Tr>
                    <Th sortKey="name" {...sortProps}>Farmer</Th><Th>Village</Th>
                    <Th sortKey="area_acres" {...sortProps}>Land</Th>
                    <Th sortKey="booking_count" align="right" {...sortProps}>Bookings</Th>
                    <Th sortKey="outstanding" align="right" {...sortProps}>Outstanding</Th>
                    <Th className="w-12"><span className="sr-only">Actions</span></Th>
                  </Tr>
                </THead>
                <TBody>
                  {rows.map((f) => (
                    <Tr key={f.id} onClick={() => openFarmer(f)} className={cn('group/row', !f.is_active && 'opacity-60')}>
                      <Td><div className="flex items-center gap-2"><FarmerIdentity farmer={f} />{!f.is_active && <Badge>Inactive</Badge>}</div></Td>
                      <Td><span className="inline-flex items-center gap-1.5 text-sm"><MapPin className="h-3.5 w-3.5 text-ink-faint" aria-hidden />{f.village_name}</span></Td>
                      <Td><LandArea farmer={f} max={maxAcres} /></Td>
                      <Td numeric><span className={cn('inline-flex min-w-[1.75rem] justify-center rounded-md px-1.5 py-0.5 text-xs font-bold', f.booking_count > 0 ? 'bg-forest-50 text-forest-700' : 'text-ink-faint')}>{f.booking_count}</span></Td>
                      <Td numeric><DuesPill value={f.outstanding} /></Td>
                      <Td onClick={(e) => e.stopPropagation()}><RowActions farmer={f} isManager={isManager} onView={openFarmer} onEdit={openForm} onToggle={setToggleTarget} /></Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            </div>

            <ul className="space-y-3 bg-canvas p-3 md:hidden">
              {rows.map((f) => (
                <li key={f.id} className={cn('group/row relative rounded-md border border-stone-200 bg-white p-3.5 transition-colors active:bg-forest-50', !f.is_active && 'opacity-60')}>
                  <div className="flex items-start gap-2">
                    <button type="button" onClick={() => openFarmer(f)} className="min-w-0 flex-1 text-left after:absolute after:inset-0 after:content-['']" aria-label={`Open ${f.name}`}>
                      <FarmerIdentity farmer={f} />
                    </button>
                    <div className="relative z-10 -mr-2 -mt-1"><RowActions farmer={f} isManager={isManager} onView={openFarmer} onEdit={openForm} onToggle={setToggleTarget} /></div>
                  </div>
                  <div className="mt-3 flex items-end justify-between gap-3 border-t border-stone-200 pt-3">
                    <div className="min-w-0"><p className="micro-label mb-1 flex items-center gap-1"><MapPin className="h-3 w-3" aria-hidden />{f.village_name}</p><LandArea farmer={f} max={maxAcres} /></div>
                    <div className="shrink-0 text-right"><p className="micro-label mb-1">{f.booking_count} {f.booking_count === 1 ? 'booking' : 'bookings'}</p><DuesPill value={f.outstanding} /></div>
                  </div>
                  {!f.is_active && <div className="mt-2"><Badge>Inactive</Badge></div>}
                </li>
              ))}
            </ul>
            <Pagination page={page} count={data.count} pageSize={PAGE_SIZE} onPageChange={setPage} />
          </div>
        )}
      </Panel>

      {villages && landUnits && (
        <FarmerFormDialog open={formState.open} onOpenChange={(o) => setFormState((s) => ({ ...s, open: o }))} farmer={formState.farmer}
          villages={villages} landUnits={landUnits} onSaved={refreshAll} />
      )}
      <FarmerDrawer farmerId={openId ? Number(openId) : null} onClose={closeFarmer} refreshKey={refreshKey}
        onEdit={(farmer) => openForm(farmer)} />
      <ConfirmDialog open={!!toggleTarget} onOpenChange={(o) => !o && setToggleTarget(null)} loading={toggling}
        title={toggleTarget?.is_active ? 'Deactivate farmer?' : 'Reactivate farmer?'}
        description={toggleTarget?.is_active ? `${toggleTarget?.name} will no longer appear for new bookings. Their history and invoices are kept.` : `${toggleTarget?.name} will be available for bookings again.`}
        confirmLabel={toggleTarget?.is_active ? 'Deactivate' : 'Reactivate'} tone={toggleTarget?.is_active ? 'danger' : 'primary'} onConfirm={confirmToggle} />
    </>
  )
}
