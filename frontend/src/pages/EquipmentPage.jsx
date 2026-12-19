import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { LayoutGrid, Plus, Rows3, Search, Tractor } from 'lucide-react'
import {
  Badge, Button, ConfirmDialog, EmptyState, ErrorState, Input, PageHeader, Panel, Select, Skeleton, Table, TBody, Td, Th, THead, Tr,
} from '../components/ui'
import { CategoryStrip } from '../components/equipment/CategoryStrip'
import { EquipmentCard } from '../components/equipment/EquipmentCard'
import { EquipmentDrawer } from '../components/equipment/EquipmentDrawer'
import { EquipmentFormDialog } from '../components/equipment/EquipmentFormDialog'
import { MachineMenu } from '../components/equipment/MachineMenu'
import { ServiceMeter } from '../components/equipment/ServiceMeter'
import { displayStatus } from '../components/equipment/equipmentUtils'
import { useAsync } from '../hooks/useAsync'
import { useLocalStorage } from '../hooks/useLocalStorage'
import { useAuth } from '../services/auth'
import { listEquipment, updateEquipment } from '../services/equipment'
import { errorMessage } from '../utils/errors'
import { formatDateTime, pluralize } from '../utils/format'
import { cn } from '../utils/cn'

const STATUS_FILTERS = [
  { value: 'available', label: 'Available' }, { value: 'in_use', label: 'In use now' },
  { value: 'maintenance', label: 'Under maintenance' }, { value: 'out_of_service', label: 'Out of service' },
]

const STATUS_COPY = {
  maintenance: { title: 'Mark under maintenance?', confirm: 'Mark under maintenance' },
  out_of_service: { title: 'Mark out of service?', confirm: 'Mark out of service' },
  available: { title: 'Put back in service?', confirm: 'Back in service' },
}

/** Does the machine match the status filter? "In use now" is derived, the rest use the stored status. */
const matchesStatus = (e, filter) => !filter || (filter === 'in_use' ? e.in_use_now : e.status === filter)

export default function EquipmentPage() {
  const { isManager } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const openId = Number(searchParams.get('machine')) || null

  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState('')
  const [view, setView] = useLocalStorage('kf_equipment_view', 'grid')
  const [formState, setFormState] = useState({ open: false, equipment: null })
  const [statusChange, setStatusChange] = useState(null) // { equipment, status }
  const [changing, setChanging] = useState(false)

  const { data, loading, error, reload } = useAsync(listEquipment)
  const all = data ?? []
  const tractors = useMemo(() => all.filter((e) => e.category === 'tractor'), [all])

  const visible = all.filter((e) => {
    const q = search.trim().toLowerCase()
    const matchesSearch = !q || [e.code, e.name, e.brand_model].some((v) => v?.toLowerCase().includes(q))
    return matchesSearch && (!category || e.category === category) && matchesStatus(e, status)
  })
  const filtered = !!(search || category || status)
  const clearFilters = () => { setSearch(''); setCategory(''); setStatus('') }

  const openMachine = (e) => setSearchParams({ machine: e.id })
  const closeMachine = () => setSearchParams({})
  const openForm = (equipment = null) => setFormState({ open: true, equipment })

  // Maintenance change: only ask for confirmation when it would leave booked jobs on a machine that cannot work
  const requestStatusChange = (equipment, newStatus) => {
    if (newStatus !== 'available' && equipment.upcoming_reservations.length > 0) setStatusChange({ equipment, status: newStatus })
    else applyStatus(equipment, newStatus)
  }

  const applyStatus = async (equipment, newStatus) => {
    setChanging(true)
    try {
      await updateEquipment(equipment.id, { status: newStatus })
      toast.success(`${equipment.code}: ${STATUS_COPY[newStatus].confirm.toLowerCase()}`)
      setStatusChange(null)
      reload({ silent: true })
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setChanging(false)
    }
  }

  const openMachineRecord = all.find((e) => e.id === openId) ?? null
  const menuProps = { isManager, onView: openMachine, onEdit: openForm, onChangeStatus: requestStatusChange }
  const pending = statusChange && STATUS_COPY[statusChange.status]
  const upcomingCount = statusChange?.equipment.upcoming_reservations.length ?? 0

  return (
    <>
      <PageHeader eyebrow="Fleet & people" title="Equipment" description="Every machine in the fleet: where it stands today, when it needs service and what is booked on it."
        actions={isManager && <Button variant="accent" icon={<Plus className="h-4 w-4" />} onClick={() => openForm()}>Add equipment</Button>} />

      {loading && !data ? (
        <div className="space-y-4"><Skeleton className="h-20" /><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-48" />)}</div></div>
      ) : error ? (
        <Panel><ErrorState message={error} onRetry={reload} /></Panel>
      ) : (
        <div className="space-y-4">
          <CategoryStrip equipment={all} selected={category} onSelect={setCategory} />

          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <div className="relative md:w-80">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
              <Input aria-label="Search equipment by code, name or brand" placeholder="Search code, name or brand" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <Select aria-label="Filter by status" className="md:w-52" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses" options={STATUS_FILTERS} />
            <p className="num text-xs text-ink-muted md:ml-2" aria-live="polite">{pluralize(visible.length, 'machine')}{filtered && ` of ${all.length}`}</p>
            <div role="group" aria-label="View" className="flex rounded-md border border-stone-300 bg-stone-100 p-0.5 md:ml-auto">
              {[{ key: 'grid', label: 'Cards', icon: LayoutGrid }, { key: 'table', label: 'Table', icon: Rows3 }].map(({ key, label, icon: Icon }) => (
                <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}
                  className={cn('flex h-9 flex-1 items-center justify-center gap-1.5 rounded px-3 text-xs font-semibold transition-colors md:flex-none', view === key ? 'bg-white text-ink shadow-sm' : 'text-ink-muted hover:text-ink')}>
                  <Icon className="h-3.5 w-3.5" aria-hidden />{label}
                </button>
              ))}
            </div>
          </div>

          {visible.length === 0 ? (
            <Panel>
              <EmptyState icon={Tractor} title={filtered ? 'No machines match these filters' : 'No equipment yet'}
                description={filtered ? 'Try a different search, category or status.' : 'Add your first machine to start scheduling jobs.'}
                action={filtered ? <Button variant="secondary" onClick={clearFilters}>Clear filters</Button> : isManager && <Button onClick={() => openForm()} icon={<Plus className="h-4 w-4" />}>Add equipment</Button>} />
            </Panel>
          ) : view === 'grid' ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {visible.map((e) => <EquipmentCard key={e.id} equipment={e} {...menuProps} />)}
            </div>
          ) : (
            <Panel flush>
              <div className="hidden md:block">
                <Table>
                  <THead>
                    <Tr><Th>Machine</Th><Th>Category</Th><Th>Status</Th><Th className="w-64">Engine hours</Th><Th>Next job</Th><Th className="w-12"><span className="sr-only">Actions</span></Th></Tr>
                  </THead>
                  <TBody>
                    {visible.map((e) => {
                      const s = displayStatus(e)
                      return (
                        <Tr key={e.id} onClick={() => openMachine(e)}>
                          <Td><p className="font-kpi text-base leading-none">{e.code}</p><p className="mt-1 max-w-[16rem] truncate text-xs text-ink-muted">{e.name}</p></Td>
                          <Td>{e.category_label}</Td>
                          <Td><Badge tone={s.tone} dot>{s.label}</Badge></Td>
                          <Td><ServiceMeter equipment={e} compact /></Td>
                          <Td className="num whitespace-nowrap text-xs text-ink-soft">{e.next_reservation_start ? formatDateTime(e.next_reservation_start) : '-'}</Td>
                          <Td onClick={(ev) => ev.stopPropagation()}><MachineMenu equipment={e} {...menuProps} /></Td>
                        </Tr>
                      )
                    })}
                  </TBody>
                </Table>
              </div>
              <ul className="divide-y divide-stone-200 md:hidden">
                {visible.map((e) => {
                  const s = displayStatus(e)
                  return (
                    <li key={e.id} className="flex items-start gap-2 p-4">
                      <button type="button" onClick={() => openMachine(e)} className="min-w-0 flex-1 text-left">
                        <div className="flex items-center justify-between gap-2"><span className="font-kpi text-base">{e.code}</span><Badge tone={s.tone} dot>{s.label}</Badge></div>
                        <p className="mt-1 truncate text-xs text-ink-muted">{e.name}</p>
                        <div className="mt-3"><ServiceMeter equipment={e} compact /></div>
                      </button>
                      <MachineMenu equipment={e} {...menuProps} />
                    </li>
                  )
                })}
              </ul>
            </Panel>
          )}
        </div>
      )}

      <EquipmentFormDialog open={formState.open} onOpenChange={(o) => setFormState((s) => ({ ...s, open: o }))} equipment={formState.equipment}
        tractors={tractors} onSaved={() => reload({ silent: true })} />
      <EquipmentDrawer equipment={openMachineRecord} all={all} isManager={isManager} onClose={closeMachine} onEdit={openForm} onChangeStatus={requestStatusChange} />
      <ConfirmDialog open={!!statusChange} onOpenChange={(o) => !o && setStatusChange(null)} loading={changing}
        title={pending?.title} confirmLabel={pending?.confirm} tone="danger"
        description={statusChange && `${statusChange.equipment.code} has ${pluralize(upcomingCount, 'upcoming reservation')}. They will stay booked on this machine, so reschedule them manually if it will not be ready in time. Continue?`}
        onConfirm={() => applyStatus(statusChange.equipment, statusChange.status)} />
    </>
  )
}
