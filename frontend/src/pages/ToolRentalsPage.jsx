import { useState } from 'react'
import { ArrowUpFromLine } from 'lucide-react'
import { toast } from 'sonner'
import { Button, ErrorState, KpiStat, PageHeader, Panel, Skeleton, Tabs } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { useQuickAction } from '../hooks/useQuickAction'
import { useAuth } from '../services/auth'
import { getToolRental, listToolRentals, listToolUnits, toolPolicy, setToolStatus, toolSummary, whoHasWhat } from '../services/tools'
import { errorMessage } from '../utils/errors'
import { formatINR } from '../utils/format'
import { ToolBoard } from '../components/tools/ToolBoard'
import { OutPanel } from '../components/tools/OutPanel'
import { SettleQueue } from '../components/tools/SettleQueue'
import { CheckoutDialog } from '../components/tools/CheckoutDialog'
import { ReturnDialog } from '../components/tools/ReturnDialog'
import { ChaseDialog } from '../components/tools/ChaseDialog'
import { WriteOffDialog } from '../components/tools/WriteOffDialog'
import { PayBalanceDialog } from '../components/tools/PayBalanceDialog'
import { ToolHistoryDrawer } from '../components/tools/ToolHistoryDrawer'

export default function ToolRentalsPage() {
  const { isManager } = useAuth()
  const [tab, setTab] = useState('board')
  const [checkout, setCheckout] = useState({ open: false, tool: null })
  const [ret, setRet] = useState({ open: false, rental: null })
  const [chase, setChase] = useState({ open: false, rental: null })
  const [review, setReview] = useState({ open: false, rental: null })
  const [pay, setPay] = useState({ open: false, rental: null })
  const [history, setHistory] = useState({ open: false, tool: null })

  const units = useAsync(listToolUnits, [])
  const out = useAsync(whoHasWhat, [])
  const policy = useAsync(toolPolicy, [])
  useQuickAction('checkout', () => setCheckout({ open: true, tool: null }), { when: isManager && !!units.data && !!policy.data }) // palette: Check out a tool
  const summary = useAsync(toolSummary, [], { enabled: isManager })
  const queue = useAsync(async () => {
    const [returned, settled] = await Promise.all([listToolRentals({ status: 'returned', page_size: 100 }), listToolRentals({ owing: 1, page_size: 100 })])
    return { returned: returned.results, owing: settled.results }
  }, [], { enabled: isManager })

  const refresh = () => { units.reload({ silent: true }); out.reload({ silent: true }); summary.reload({ silent: true }); queue.reload({ silent: true }) }

  const openRental = async (id, setter) => {
    try { setter({ open: true, rental: await getToolRental(id) }) } catch (e) { toast.error(errorMessage(e)) }
  }
  const changeStatus = async (unit, status) => {
    try { await setToolStatus(unit.id, status); toast.success(`${unit.code} marked ${status.replace('_', ' ')}`); refresh() } catch (e) { toast.error(errorMessage(e)) }
  }
  const tools = units.data || []
  const rows = out.data || []
  const counts = {
    available: tools.filter((t) => t.display_status === 'available').length,
    out: rows.length,
    overdue: rows.filter((r) => r.days_overdue > 0).length,
    workshop: tools.filter((t) => ['damaged', 'under_repair'].includes(t.display_status)).length,
  }
  const tabs = [
    { value: 'board', label: 'Tool board', count: tools.length },
    { value: 'out', label: 'Who has what', count: rows.length },
    ...(isManager ? [{ value: 'settle', label: 'To settle', count: (queue.data?.returned.length || 0) + (queue.data?.owing.length || 0) }] : []),
  ]

  return (
    <div>
      <PageHeader eyebrow="Small tools" title="Tool rentals"
        description="Sprayers, pumps and other small tools: which one is with which farmer, who is late, and a fair settlement of days, damage and deposit."
        actions={<Button size="lg" icon={<ArrowUpFromLine className="h-4 w-4" />} onClick={() => setCheckout({ open: true, tool: null })}>Check out a tool</Button>} />

      <div className="mb-6 grid grid-cols-2 gap-x-6 gap-y-5 rounded-md border border-stone-200 bg-white p-4 shadow-sm sm:p-5 lg:grid-cols-4 xl:grid-cols-7">
        <KpiStat label="In the shed" value={counts.available} loading={units.loading} />
        <KpiStat label="With farmers" value={counts.out} loading={out.loading} />
        <KpiStat label="Overdue" value={counts.overdue} tone={counts.overdue ? 'danger' : undefined} loading={out.loading} />
        <KpiStat label="Repair / damaged" value={counts.workshop} tone={counts.workshop ? 'warning' : undefined} loading={units.loading} />
        {isManager && (
          <>
            <KpiStat label="Deposits held" value={formatINR(summary.data?.deposits_held)} hint="Liability, not revenue" loading={summary.loading} />
            <KpiStat label="Revenue recognised" value={formatINR(summary.data?.revenue_recognised)} hint="Rental + late days" loading={summary.loading} />
            <KpiStat label="Owed by farmers" value={formatINR(summary.data?.receivables)} tone={summary.data?.receivables ? 'danger' : undefined} loading={summary.loading} />
          </>
        )}
      </div>

      <Tabs tabs={tabs} value={tab} onChange={setTab} className="mb-5 overflow-x-auto" />

      {tab === 'board' && (units.error ? <ErrorState message={units.error} onRetry={units.reload} /> : units.loading ? (
        <div className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-44" />)}</div>
      ) : (
        <ToolBoard units={tools} isManager={isManager} onStatus={changeStatus} onCheckout={(tool) => setCheckout({ open: true, tool })} onReturn={(id) => openRental(id, setRet)} onHistory={(tool) => setHistory({ open: true, tool })} />
      ))}

      {tab === 'out' && (out.error ? <ErrorState message={out.error} onRetry={out.reload} /> : out.loading ? <Skeleton className="h-40" /> : (
        <OutPanel rows={rows} isManager={isManager} onChase={(r) => setChase({ open: true, rental: r })}
          onReturn={(id) => openRental(id, setRet)} onReview={(r) => setReview({ open: true, rental: r })} />
      ))}

      {tab === 'settle' && isManager && (queue.error ? <ErrorState message={queue.error} onRetry={queue.reload} /> : queue.loading ? <Skeleton className="h-40" /> : (
        <SettleQueue returned={queue.data.returned} owing={queue.data.owing} onSettle={(r) => openRental(r.id, setRet)} onPay={(r) => setPay({ open: true, rental: r })} />
      ))}

      {isManager && (
        <Panel className="mt-8" title="Rental policy in force" caption="Edited in Django admin">
          <p className="text-sm text-ink-soft">
            Deposit {formatINR(policy.data?.deposit_amount)} - rental charged per started 24-hour day (minimum {policy.data?.min_billable_days || 1}) - late days are billed on their own at {Number(policy.data?.late_rate_multiplier || 1)}x the daily rate -
            damage is taken from the deposit, the rest is refunded, and anything above the deposit is a balance the farmer owes.
          </p>
        </Panel>
      )}

      <CheckoutDialog open={checkout.open} onOpenChange={(o) => setCheckout((s) => ({ ...s, open: o }))} tools={tools} tool={checkout.tool} policy={policy.data} onDone={refresh} />
      <ReturnDialog open={ret.open} onOpenChange={(o) => setRet((s) => ({ ...s, open: o }))} rental={ret.rental} isManager={isManager} onDone={refresh} />
      <ChaseDialog open={chase.open} onOpenChange={(o) => setChase((s) => ({ ...s, open: o }))} rental={chase.rental} />
      <WriteOffDialog open={review.open} onOpenChange={(o) => setReview((s) => ({ ...s, open: o }))} rental={review.rental} onDone={refresh} />
      <PayBalanceDialog open={pay.open} onOpenChange={(o) => setPay((s) => ({ ...s, open: o }))} rental={pay.rental} onDone={refresh} />
      <ToolHistoryDrawer open={history.open} onOpenChange={(o) => setHistory((s) => ({ ...s, open: o }))} tool={history.tool} isManager={isManager} />
    </div>
  )
}
