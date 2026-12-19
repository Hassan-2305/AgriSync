import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Eye, MoreHorizontal, Pencil, Plus, Power, Search, Users } from 'lucide-react'
import {
  Badge, Button, ConfirmDialog, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, EmptyState, ErrorState,
  Input, PageHeader, Pagination, Panel, Select, SkeletonRows, Table, TBody, Td, Th, THead, Tr,
} from '../components/ui'
import { FarmerFormDialog } from '../components/farmers/FarmerFormDialog'
import { FarmerDrawer } from '../components/farmers/FarmerDrawer'
import { FarmerIdentity } from '../components/farmers/FarmerIdentity'
import { LandArea } from '../components/farmers/LandArea'
import { useAsync } from '../hooks/useAsync'
import { useDebounce } from '../hooks/useDebounce'
import { useAuth } from '../services/auth'
import { deactivateFarmer, listFarmers, reactivateFarmer } from '../services/farmers'
import { listLandUnits, listVillages } from '../services/villages'
import { errorMessage } from '../utils/errors'
import { formatINR } from '../utils/format'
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

const Outstanding = ({ value }) => (
  <span className={cn('num font-semibold', value > 0 ? 'text-danger' : 'text-ink-muted')}>{value > 0 ? formatINR(value) : '-'}</span>
)

export default function FarmersPage() {
  const { isManager } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const openId = searchParams.get('farmer')

  const [search, setSearch] = useState('')
  const [village, setVillage] = useState('')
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
  const openFarmer = (f) => setSearchParams({ farmer: f.id })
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

  return (
    <>
      <PageHeader eyebrow="Fleet & people" title="Farmers" description="Everyone the business serves: contact, land, booking history and what they owe."
        actions={isManager && <Button variant="accent" icon={<Plus className="h-4 w-4" />} onClick={() => openForm()}>Add farmer</Button>} />

      <Panel flush>
        <div className="flex flex-col gap-3 border-b border-stone-200 p-3 md:flex-row md:items-center">
          <div className="relative md:w-80">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
            <Input aria-label="Search farmers by name or phone" placeholder="Search name or phone" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select aria-label="Filter by village" className="md:w-52" value={village} onChange={(e) => setVillage(e.target.value)} placeholder="All villages" options={(villages ?? []).map((v) => ({ value: v.id, label: v.name }))} />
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
                    <Tr key={f.id} onClick={() => openFarmer(f)} className={cn(!f.is_active && 'opacity-60')}>
                      <Td><div className="flex items-center gap-2"><FarmerIdentity farmer={f} />{!f.is_active && <Badge>Inactive</Badge>}</div></Td>
                      <Td>{f.village_name}</Td>
                      <Td><LandArea farmer={f} /></Td>
                      <Td numeric>{f.booking_count}</Td>
                      <Td numeric><Outstanding value={f.outstanding} /></Td>
                      <Td onClick={(e) => e.stopPropagation()}><RowActions farmer={f} isManager={isManager} onView={openFarmer} onEdit={openForm} onToggle={setToggleTarget} /></Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            </div>

            <ul className="divide-y divide-stone-200 md:hidden">
              {rows.map((f) => (
                <li key={f.id} className={cn('flex items-start gap-2 p-4', !f.is_active && 'opacity-60')}>
                  <button type="button" onClick={() => openFarmer(f)} className="min-w-0 flex-1 text-left">
                    <FarmerIdentity farmer={f} />
                    <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                      <div><p className="micro-label">Village</p><p className="mt-0.5 truncate">{f.village_name}</p></div>
                      <div><p className="micro-label">Land</p><div className="mt-0.5"><LandArea farmer={f} /></div></div>
                      <div><p className="micro-label">Owes</p><p className="mt-0.5"><Outstanding value={f.outstanding} /></p></div>
                    </div>
                  </button>
                  <RowActions farmer={f} isManager={isManager} onView={openFarmer} onEdit={openForm} onToggle={setToggleTarget} />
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
