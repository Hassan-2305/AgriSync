import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, Search, UserCog } from 'lucide-react'
import { Button, EmptyState, ErrorState, Furrow, Input, PageHeader, Panel, Skeleton } from '../components/ui'
import { OperatorCard } from '../components/operators/OperatorCard'
import { OperatorDrawer } from '../components/operators/OperatorDrawer'
import { OperatorFormDialog } from '../components/operators/OperatorFormDialog'
import { workload } from '../components/operators/operatorUtils'
import { useAsync } from '../hooks/useAsync'
import { useAuth } from '../services/auth'
import { listOperators } from '../services/operators'
import { pluralize } from '../utils/format'
import { cn } from '../utils/cn'

const ACTIVE_FILTERS = [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'all', label: 'All' }]

function CrewBand({ operators }) {
  const crew = operators.filter((o) => o.is_active)
  const loads = crew.map((o) => ({ o, w: workload(o) }))
  const booked = loads.filter((l) => l.w.jobs.length > 0).length
  const hours = loads.reduce((t, l) => t + l.w.booked, 0)
  const capacity = loads.reduce((t, l) => t + l.w.shift, 0)
  const free = crew.length - booked
  const pctBooked = capacity ? Math.round((hours / capacity) * 100) : 0
  const stats = [
    { label: 'Crew on roster', value: crew.length, hint: `${operators.length - crew.length} inactive` },
    { label: 'Free today', value: free, hint: 'no jobs in the 06-18 day' },
    { label: 'Booked today', value: booked, hint: 'with at least one job' },
    { label: 'Crew hours booked', value: `${Math.round(hours)} h`, hint: `${pctBooked}% of ${Math.round(capacity)} shift hours` },
  ]
  return (
    <section aria-label="Crew summary" className="relative overflow-hidden rounded-md border border-stone-200 bg-gradient-to-br from-forest-50 via-white to-white">
      <Furrow className="text-forest/10" lines={8} />
      <dl className="relative grid grid-cols-2 divide-x divide-stone-200 md:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="min-w-0 px-4 py-3">
            <dt className="micro-label">{s.label}</dt>
            <dd className="font-kpi mt-1 text-2xl leading-none">{s.value}</dd>
            <dd className="mt-1.5 truncate text-xs text-ink-muted">{s.hint}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export default function OperatorsPage() {
  const { isManager } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const openId = Number(searchParams.get('operator')) || null

  const [search, setSearch] = useState('')
  const [active, setActive] = useState('active')
  const [formState, setFormState] = useState({ open: false, operator: null })

  const { data, loading, error, reload } = useAsync(listOperators)
  const all = data ?? []

  const q = search.trim().toLowerCase()
  const visible = all.filter((o) =>
    (!q || o.name.toLowerCase().includes(q) || (o.phone ?? '').includes(q)) &&
    (active === 'all' || (active === 'active') === o.is_active))
  const filtered = !!(q || active !== 'active')

  const openForm = (operator = null) => setFormState({ open: true, operator })
  const openOperator = (o) => setSearchParams({ operator: o.id })

  return (
    <>
      <PageHeader eyebrow="Fleet & people" title="Operators" description="Drivers and skilled operators: what they can run, when they work and what is on their plate."
        actions={isManager && <Button variant="accent" icon={<Plus className="h-4 w-4" />} onClick={() => openForm()}>Add operator</Button>} />

      <div className="space-y-4">
        {data && <CrewBand operators={all} />}
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative md:w-80">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
            <Input aria-label="Search operators by name or phone" placeholder="Search name or phone" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <p className="num text-xs text-ink-muted" aria-live="polite">{data && pluralize(visible.length, 'operator')}</p>
          <div role="group" aria-label="Status filter" className="flex rounded-md border border-stone-300 bg-stone-100 p-0.5 md:ml-auto">
            {ACTIVE_FILTERS.map((f) => (
              <button key={f.value} type="button" aria-pressed={active === f.value} onClick={() => setActive(f.value)}
                className={cn('h-9 flex-1 rounded px-3 text-xs font-semibold transition-colors md:flex-none', active === f.value ? 'bg-white text-ink shadow-sm' : 'text-ink-muted hover:text-ink')}>{f.label}</button>
            ))}
          </div>
        </div>

        {loading && !data ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-44" />)}</div>
        ) : error ? (
          <Panel><ErrorState message={error} onRetry={reload} /></Panel>
        ) : visible.length === 0 ? (
          <Panel>
            <EmptyState icon={UserCog} title={filtered ? 'No operators match these filters' : 'No operators yet'}
              description={filtered ? 'Try a different name or status.' : 'Add an operator so jobs can be assigned.'}
              action={!filtered && isManager && <Button onClick={() => openForm()} icon={<Plus className="h-4 w-4" />}>Add operator</Button>} />
          </Panel>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {visible.map((o) => <OperatorCard key={o.id} operator={o} isManager={isManager} onView={openOperator} onEdit={openForm} />)}
          </div>
        )}
      </div>

      <OperatorFormDialog open={formState.open} onOpenChange={(o) => setFormState((s) => ({ ...s, open: o }))} operator={formState.operator} onSaved={() => reload({ silent: true })} />
      <OperatorDrawer operator={all.find((o) => o.id === openId) ?? null} isManager={isManager} onClose={() => setSearchParams({})} onEdit={openForm} />
    </>
  )
}
