import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, PartyPopper } from 'lucide-react'
import { EmptyState, ErrorState, PageHeader, Panel, Select, Skeleton } from '../components/ui'
import { AlertCard, SEVERITY } from '../components/actions/AlertCard'
import { Segmented } from '../components/analytics/shared'
import { useAuth } from '../services/auth'
import { useAsync } from '../hooks/useAsync'
import { getActions } from '../services/analytics'
import { formatRelative } from '../utils/format'
import { cn } from '../utils/cn'

const STATUS = [
  { value: 'active', label: 'To do' }, { value: 'acknowledged', label: 'Acknowledged' }, { value: 'snoozed', label: 'Snoozed' },
  { value: 'resolved', label: 'Resolved' }, { value: 'all', label: 'All' },
]
const ORDER = ['critical', 'high', 'medium', 'low']

export default function ActionCenterPage() {
  const { isManager } = useAuth()
  const [status, setStatus] = useState('active')
  const [severity, setSeverity] = useState('')
  const [type, setType] = useState('')
  const params = useMemo(() => ({ status, severity: severity || undefined, type: type || undefined }), [status, severity, type])
  const { data, loading, error, reload } = useAsync(() => getActions(params), [JSON.stringify(params)])
  const everything = useAsync(() => getActions({ status: 'active' }), [])  // for the severity tiles: unaffected by the filters
  useEffect(() => {
    const t = setInterval(() => { reload({ silent: true }); everything.reload({ silent: true }) }, 60000)
    return () => clearInterval(t)
  }, [reload, everything.reload]) // eslint-disable-line react-hooks/exhaustive-deps
  const changed = () => { reload({ silent: true }); everything.reload({ silent: true }) }

  const tiles = ORDER.map((s) => ({ s, n: (everything.data?.results || []).filter((a) => a.severity === s && a.status === 'open').length }))
  const grouped = ORDER.map((s) => ({ s, items: (data?.results || []).filter((a) => a.severity === s) })).filter((g) => g.items.length)
  const filtered = !!(severity || type) || status !== 'active'

  return (
    <>
      <PageHeader eyebrow="Operations" title="Action centre"
        description={isManager ? 'What needs a decision right now. Every card is built from live records and disappears by itself once the cause is fixed.' : 'Operational alerts that involve you or your machines.'} />

      <section aria-label="Open alerts by severity" className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(({ s, n }) => (
          <button key={s} type="button" aria-pressed={severity === s} onClick={() => setSeverity((v) => (v === s ? '' : s))}
            className={cn('rounded-lg border bg-white p-4 text-left shadow-sm transition-[border-color,box-shadow] duration-150 hover:border-forest-300', severity === s ? 'border-forest ring-2 ring-harvest/40' : 'border-stone-200')}>
            <p className="micro-label flex items-center gap-2"><span className={cn('h-2.5 w-2.5 rounded-full', { critical: 'bg-danger', high: 'bg-[#C8742B]', medium: 'bg-harvest-500', low: 'bg-info' }[s])} aria-hidden />{SEVERITY[s].label}</p>
            <div className={cn('font-kpi mt-1.5 text-[2rem] leading-none', n > 0 && s === 'critical' && 'text-danger')}>{everything.loading && !everything.data ? <Skeleton className="h-8 w-10" /> : n}</div>
            <p className="mt-1 text-xs text-ink-muted">open alert{n === 1 ? '' : 's'}</p>
          </button>
        ))}
      </section>

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Segmented label="Status" options={STATUS} value={status} onChange={setStatus} />
        <Select aria-label="Alert type" className="h-9 w-56" value={type} onChange={(e) => setType(e.target.value)} placeholder="All alert types"
          options={(data?.types || []).map((t) => ({ value: t.value, label: t.label }))} />
        {(severity || type) && <button type="button" className="text-sm font-semibold text-forest-500 hover:underline" onClick={() => { setSeverity(''); setType('') }}>Clear filters</button>}
        {data && <p className="ml-auto text-xs text-ink-muted">Updated {formatRelative(data.generated_at)}</p>}
      </div>

      {data?.warnings?.length > 0 && (
        <p role="alert" className="mb-4 flex items-start gap-2 rounded-md border border-warning-border bg-warning-soft/70 px-4 py-2.5 text-sm text-ink-soft">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />Some alert sources could not be read right now ({data.warnings.join(', ')}). The rest are shown.
        </p>
      )}

      {error && !data ? <Panel><ErrorState message={error} onRetry={reload} /></Panel> : loading && !data ? (
        <div className="space-y-3" role="status" aria-label="Loading alerts">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-40 rounded-lg" />)}</div>
      ) : grouped.length === 0 ? (
        <Panel><EmptyState icon={PartyPopper} title={filtered ? 'Nothing matches these filters' : 'All clear'}
          description={filtered ? 'Try another status or clear the filters.' : 'No machines overdue, no urgent jobs waiting, no dues past their date. This list refreshes every minute.'} /></Panel>
      ) : (
        <div className="space-y-6">
          {grouped.map(({ s, items }) => (
            <section key={s} aria-label={`${SEVERITY[s].label} alerts`}>
              <h2 className="mb-2.5 flex items-center gap-2 font-display text-sm font-bold tracking-[-0.01em]">{SEVERITY[s].label}<span className="num rounded-full bg-stone-200/80 px-2 text-xs font-bold leading-5 text-ink-soft">{items.length}</span></h2>
              <ul className="space-y-3">{items.map((a) => <AlertCard key={a.key} alert={a} canAct={isManager} onChanged={changed} />)}</ul>
            </section>
          ))}
        </div>
      )}
    </>
  )
}
