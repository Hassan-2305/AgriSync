import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { BookOpen, MapPin, Search } from 'lucide-react'
import { EmptyState, ErrorState, Input, PageHeader, Panel, SkeletonRows, Tabs } from '../components/ui'
import { KhataDetail } from '../components/khata/KhataDetail'
import { useAsync } from '../hooks/useAsync'
import { useDebounce } from '../hooks/useDebounce'
import { khataVillages, listKhataFarmers } from '../services/finance'
import { formatINR, pluralize } from '../utils/format'
import { cn } from '../utils/cn'

function VillageDues({ onPick }) {
  const { data, loading, error, reload } = useAsync(khataVillages)
  if (loading && !data) return <SkeletonRows rows={5} />
  if (error) return <ErrorState message={error} onRetry={reload} />
  const rows = data.results
  const max = Math.max(1, ...rows.map((r) => Number(r.outstanding)))
  if (!rows.length) return <EmptyState icon={MapPin} title="No dues anywhere" description="Every invoice is settled." />
  return (
    <div>
      <div className="border-b border-stone-200 bg-stone-50 px-4 py-3"><p className="micro-label">Total owed (invoices)</p><p className="font-kpi num text-2xl text-danger">{formatINR(data.total_outstanding)}</p></div>
      <ul className="divide-y divide-stone-200">
        {rows.map((r) => (
          <li key={r.village_id} className="px-4 py-3">
            <button type="button" className="block w-full text-left" onClick={() => onPick(r.village)}>
              <div className="flex items-baseline justify-between gap-2"><p className="font-semibold">{r.village}</p><p className="num font-bold text-danger">{formatINR(r.outstanding)}</p></div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-stone-200"><div className="h-full rounded-full bg-gradient-to-r from-harvest to-danger/80" style={{ width: `${(Number(r.outstanding) / max) * 100}%` }} /></div>
              <p className="mt-1 text-xs text-ink-muted">{pluralize(r.farmers, 'farmer')} - {pluralize(r.invoices, 'open bill')}{Number(r.overdue) > 0 && <span className="font-semibold text-danger"> - {formatINR(r.overdue)} overdue</span>}</p>
            </button>
          </li>
        ))}
      </ul>
      <p className="px-4 pb-3 text-[11px] text-ink-muted">{data.note} Tap a village to search its farmers.</p>
    </div>
  )
}

export default function KhataPage() {
  const [params, setParams] = useSearchParams()
  const farmerId = Number(params.get('farmer')) || null
  const [tab, setTab] = useState('farmers')
  const [search, setSearch] = useState('')
  const q = useDebounce(search)
  const list = useAsync(() => listKhataFarmers({ search: q || undefined }), [q])
  const rows = list.data?.results ?? []
  const select = (id) => setParams(id ? { farmer: id } : {})

  return (
    <>
      <PageHeader eyebrow="Finance" title="Digital Khata" description="Each farmer's credit ledger: bills, cash and UPI payments, corrections, dues and reminders - all from real records." />
      <div className="grid gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <div className={cn(farmerId && 'max-lg:hidden')}>
          <Panel flush>
            <div className="border-b border-stone-200 px-3 pt-1"><Tabs className="border-b-0" tabs={[{ value: 'farmers', label: 'Farmers' }, { value: 'villages', label: 'Dues by village' }]} value={tab} onChange={setTab} /></div>
            {tab === 'villages' ? <VillageDues onPick={(v) => { setSearch(v); setTab('farmers') }} /> : (
              <>
                <div className="relative border-b border-stone-200 p-3">
                  <Search className="pointer-events-none absolute left-6 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
                  <Input aria-label="Search farmer, phone or village" placeholder="Search farmer, phone or village" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
                </div>
                {list.loading && !list.data ? <SkeletonRows rows={6} /> : list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : rows.length === 0 ? (
                  <EmptyState icon={BookOpen} title="No farmers found" description="Try a different name, phone number or village." />
                ) : (
                  <ul className="thin-scroll max-h-[60vh] divide-y divide-stone-200 overflow-y-auto lg:max-h-[calc(100vh-18rem)]">
                    {rows.map((f) => (
                      <li key={f.id}>
                        <button type="button" onClick={() => select(f.id)} aria-current={f.id === farmerId}
                          className={cn('flex w-full items-center justify-between gap-3 border-l-4 px-4 py-3 text-left transition-colors duration-150 hover:bg-stone-50', f.id === farmerId ? 'border-l-harvest bg-forest-50/60' : 'border-l-transparent')}>
                          <div className="min-w-0"><p className="truncate font-semibold">{f.name}</p><p className="truncate text-xs text-ink-muted">{f.village}</p></div>
                          <div className="shrink-0 text-right"><p className={cn('num text-sm font-bold', Number(f.outstanding) > 0 ? 'text-danger' : 'text-ink-faint')}>{Number(f.outstanding) > 0 ? formatINR(f.outstanding) : 'Settled'}</p>
                            {Number(f.overdue) > 0 && <p className="text-[11px] font-bold text-danger">{formatINR(f.overdue)} overdue</p>}</div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </Panel>
        </div>
        <div className={cn('min-w-0', !farmerId && 'max-lg:hidden')}>
          {farmerId ? <KhataDetail key={farmerId} farmerId={farmerId} onBack={() => select(null)} onChanged={() => list.reload({ silent: true })} />
            : <Panel><EmptyState icon={BookOpen} title="Choose a farmer" description="Pick a farmer on the left to see their ledger, send a reminder or print a statement." /></Panel>}
        </div>
      </div>
    </>
  )
}
