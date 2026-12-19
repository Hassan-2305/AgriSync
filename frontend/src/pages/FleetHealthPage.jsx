import { useMemo, useState } from 'react'
import { OctagonAlert, Plus, ShieldAlert } from 'lucide-react'
import { Button, EmptyState, ErrorState, PageHeader, Panel, Skeleton, Tabs } from '../components/ui'
import { ControlRoomHeader, MachineHealthCard, TimelineDrawer } from '../components/fleet/HealthCards'
import { PartsInventory } from '../components/fleet/PartsInventory'
import { RecoveryWorkspace } from '../components/fleet/RecoveryWorkspace'
import { ReportBreakdownDialog } from '../components/fleet/ReportBreakdownDialog'
import { RepairDelayedBanner } from '../components/fleet/RepairDelayedBanner'
import { WorkOrderDialog, WorkOrdersBoard } from '../components/fleet/WorkOrdersBoard'
import { MAINT } from '../components/fleet/fleetMeta'
import { useAsync } from '../hooks/useAsync'
import { useQuickAction } from '../hooks/useQuickAction'
import { useAuth } from '../services/auth'
import { getFleetHealth } from '../services/fleet'
import { cn } from '../utils/cn'

const FILTERS = [
  { value: 'all', label: 'All machines' }, { value: 'attention', label: 'Needs attention' }, { value: 'down', label: 'Down' },
]
const DOWN = ['breakdown', 'under_repair', 'out_of_service']

export default function FleetHealthPage() {
  const { isManager } = useAuth()
  const [tab, setTab] = useState('health')
  const [filter, setFilter] = useState('all')
  const [refreshKey, setRefreshKey] = useState(0)
  const [incidentId, setIncidentId] = useState(null)
  const [report, setReport] = useState({ open: false, preset: null })
  const [orderDlg, setOrderDlg] = useState({ open: false, preset: null })
  const [history, setHistory] = useState(null)
  useQuickAction('breakdown', () => setReport({ open: true, preset: null }), { when: isManager }) // palette: Report breakdown

  const { data, loading, error, reload } = useAsync(getFleetHealth, [refreshKey], { enabled: isManager })
  const machines = useMemo(() => data?.machines ?? [], [data])
  const shown = machines.filter((m) => filter === 'all' || (filter === 'down' ? DOWN.includes(m.maintenance_status) : (MAINT[m.maintenance_status]?.rank ?? 9) <= 4))

  if (!isManager) {
    return (
      <>
        <PageHeader eyebrow="Fleet & people" title="Fleet health" description="Service by engine hours, breakdowns, repairs and spare parts." />
        <Panel><EmptyState icon={ShieldAlert} title="Managers only" description="Fleet maintenance and recovery planning are available to managers. To report a breakdown on your job, use your operator workspace." /></Panel>
      </>
    )
  }

  const tabs = [
    { value: 'health', label: 'Machine health' },
    { value: 'recovery', label: 'Breakdown recovery', count: data?.open_incidents },
    { value: 'orders', label: 'Work orders', count: data?.open_orders },
    { value: 'parts', label: 'Spare parts', count: data?.low_stock || undefined },
  ]
  const openReport = (preset = null) => setReport({ open: true, preset })
  const refresh = () => reload({ silent: true })

  return (
    <>
      <PageHeader eyebrow="Fleet & people" title="Fleet health" description="Every machine's service position by real engine hours, plus breakdown recovery, repairs and spare parts."
        actions={(
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => setOrderDlg({ open: true, preset: null })}>New work order</Button>
            <Button variant="danger" icon={<OctagonAlert className="h-4 w-4" />} onClick={() => openReport()}>Report breakdown</Button>
          </div>
        )} />

      {loading && !data ? (
        <div className="space-y-4"><Skeleton className="h-32" /><div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-44" />)}</div></div>
      ) : error ? (
        <Panel><ErrorState message={error} onRetry={reload} /></Panel>
      ) : (
        <div className="space-y-4">
          <ControlRoomHeader health={data} />
          <RepairDelayedBanner banners={data.banners} onOpenParts={() => setTab('parts')} />
          <Tabs tabs={tabs} value={tab} onChange={setTab} className="overflow-x-auto [&_button]:shrink-0 [&_button]:whitespace-nowrap" />

          {tab === 'health' && (
            <>
              <div role="group" aria-label="Filter machines" className="flex flex-wrap gap-2">
                {FILTERS.map((f) => (
                  <button key={f.value} type="button" aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}
                    className={cn('h-9 rounded-full border px-4 text-xs font-semibold transition-colors', filter === f.value ? 'border-forest bg-forest text-white' : 'border-stone-300 bg-white text-ink-soft hover:border-stone-400')}>{f.label}</button>
                ))}
              </div>
              {shown.length === 0 ? <Panel><EmptyState title="Nothing in this view" description="No machines match this filter right now." /></Panel> : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {shown.map((m) => (
                    <MachineHealthCard key={m.id} m={m} isManager={isManager} onHistory={setHistory} onReport={openReport}
                      onOrder={(mm) => setOrderDlg({ open: true, preset: mm })} onOpenIncident={(id) => { setIncidentId(id); setTab('recovery') }} />
                  ))}
                </div>
              )}
            </>
          )}
          {tab === 'recovery' && <RecoveryWorkspace selectedId={incidentId} onSelect={setIncidentId} onReport={() => openReport()} onChanged={refresh} refreshKey={refreshKey} />}
          {tab === 'orders' && <WorkOrdersBoard refreshKey={refreshKey} onChanged={refresh} onNew={() => setOrderDlg({ open: true, preset: null })} />}
          {tab === 'parts' && <PartsInventory machines={machines} refreshKey={refreshKey} onChanged={refresh} />}
        </div>
      )}

      <ReportBreakdownDialog open={report.open} onOpenChange={(o) => setReport((r) => ({ ...r, open: o }))} machines={machines} preset={report.preset}
        onReported={(res) => { setIncidentId(res.incident.id); setTab('recovery'); setRefreshKey((k) => k + 1) }} />
      <WorkOrderDialog open={orderDlg.open} onOpenChange={(o) => setOrderDlg((r) => ({ ...r, open: o }))} machines={machines} preset={orderDlg.preset}
        onSaved={() => { setRefreshKey((k) => k + 1); setTab('orders') }} />
      {history && <TimelineDrawer machine={history} onClose={() => setHistory(null)} />}
    </>
  )
}
