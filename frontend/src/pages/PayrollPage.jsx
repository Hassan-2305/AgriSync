import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { CheckCircle2, Plus, Sparkles, Wallet } from 'lucide-react'
import { Badge, Button, EmptyState, ErrorState, PageHeader, Panel, Select, Skeleton } from '../components/ui'
import { EarningsDrawer } from '../components/payroll/EarningsDrawer'
import { NewPeriodDialog, PayWagesDialog } from '../components/payroll/PayrollDialogs'
import { useAsync } from '../hooks/useAsync'
import { approvePeriod, generateWages, getPeriodSummary, listPayPeriods } from '../services/finance'
import { errorMessage } from '../utils/errors'
import { formatDate, formatINR, formatNumber } from '../utils/format'
import { cn } from '../utils/cn'

export default function PayrollPage() {
  const periods = useAsync(listPayPeriods)
  const [periodId, setPeriodId] = useState(null)
  const [busy, setBusy] = useState('')
  const [newOpen, setNewOpen] = useState(false)
  const [payTarget, setPayTarget] = useState(undefined) // undefined closed, null = everyone, object = one operator
  const [earningsFor, setEarningsFor] = useState(null)
  const [skipped, setSkipped] = useState([])

  const list = periods.data ?? []
  useEffect(() => { if (!periodId && list.length) setPeriodId(list[0].id) }, [list, periodId])
  const detail = useAsync(() => getPeriodSummary(periodId), [periodId], { enabled: !!periodId })
  const refresh = () => { periods.reload({ silent: true }); detail.reload({ silent: true }) }
  const period = detail.data?.period
  const sum = detail.data?.summary
  const entries = detail.data?.entries ?? []

  const run = (key, fn, ok) => async () => {
    setBusy(key)
    try { const r = await fn(periodId); ok?.(r); refresh() } catch (err) { toast.error(errorMessage(err)) } finally { setBusy('') }
  }
  const generate = run('gen', generateWages, (r) => {
    setSkipped(r.skipped)
    toast.success(r.created ? `${r.created} wage entr${r.created === 1 ? 'y' : 'ies'} created` : `Nothing new (${r.already_had_entry} already had entries)`)
  })
  const approve = run('app', approvePeriod, () => toast.success('Period approved'))

  return (
    <>
      <PageHeader eyebrow="Finance" title="Operator wages" description="Operators are paid for approved hours. Each job is paid once - the database refuses a second payment for the same work."
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setNewOpen(true)}>New pay period</Button>} />

      {periods.loading && !periods.data ? <Skeleton className="h-64" /> : periods.error ? <Panel><ErrorState message={periods.error} onRetry={periods.reload} /></Panel> : list.length === 0 ? (
        <Panel><EmptyState icon={Wallet} title="No pay periods yet" description="Create a period (for example a week or a month), then generate wages from completed jobs."
          action={<Button onClick={() => setNewOpen(true)}>New pay period</Button>} /></Panel>
      ) : (
        <div className="space-y-5">
          <Panel>
            <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
              <div className="md:w-80"><label className="micro-label mb-1 block" htmlFor="period">Pay period</label>
                <Select id="period" value={periodId ?? ''} onChange={(e) => { setPeriodId(Number(e.target.value)); setSkipped([]) }}
                  options={list.map((p) => ({ value: p.id, label: `${formatDate(p.start)} - ${formatDate(p.end)} (${p.status})` }))} /></div>
              {period && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" icon={<Sparkles className="h-4 w-4" />} loading={busy === 'gen'} disabled={period.status !== 'open'} onClick={generate}>Generate wages</Button>
                  <Button variant="secondary" icon={<CheckCircle2 className="h-4 w-4" />} loading={busy === 'app'} disabled={period.status !== 'open' || entries.length === 0} onClick={approve}>Approve</Button>
                  <Button icon={<Wallet className="h-4 w-4" />} disabled={period.status === 'open' || period.status === 'paid'} onClick={() => setPayTarget(null)}>Pay all</Button>
                </div>
              )}
            </div>
            {detail.data && <p className="mt-3 text-xs text-ink-muted">Overtime: hours beyond {formatNumber(detail.data.rules.overtime_after_hours_per_day)} per operator per day are paid at {formatNumber(detail.data.rules.overtime_multiplier)}x (configurable in finance settings). Hours come from the verified field record when one exists, otherwise from the job's start and end times.</p>}
          </Panel>

          {skipped.length > 0 && <div role="status" className="rounded-lg border border-warning-border bg-warning-soft px-4 py-3 text-sm"><b>{skipped.length} job(s) skipped:</b><ul className="mt-1 list-disc pl-5 text-xs">{skipped.map((s, i) => <li key={i}>{s.booking} - {s.operator}: {s.reason}</li>)}</ul></div>}

          {detail.loading && !detail.data ? <Skeleton className="h-48" /> : detail.error ? <Panel><ErrorState message={detail.error} onRetry={detail.reload} /></Panel> : detail.data && (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                {[['Total wages', formatINR(sum.total_amount), ''], ['Approved hours', `${formatNumber(sum.total_hours)} h`, ''], ['Paid so far', formatINR(sum.total_paid), 'text-success']].map(([l, v, c]) => (
                  <div key={l} className="rounded-lg border border-stone-200 bg-white p-4"><p className="micro-label">{l}</p><p className={cn('font-kpi num mt-1 text-3xl', c)}>{v}</p></div>
                ))}
              </div>

              <Panel title="By operator" flush>
                {sum.operators.length === 0 ? <EmptyState title="No wage entries in this period" description={period.status === 'open' ? 'Press Generate wages to create entries from completed jobs.' : 'Nothing was generated.'} /> : (
                  <ul className="divide-y divide-stone-200">
                    {sum.operators.map((o) => (
                      <li key={o.operator_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                        <button type="button" className="min-w-0 text-left" onClick={() => setEarningsFor(o.operator_id)}>
                          <p className="font-semibold underline-offset-4 hover:underline">{o.operator}</p>
                          <p className="num text-xs text-ink-muted">{o.jobs} job(s) - {formatNumber(o.hours)} h{Number(o.overtime_hours) > 0 && ` (${formatNumber(o.overtime_hours)} h overtime)`} at {formatINR(o.wage_rate)}/h</p>
                        </button>
                        <div className="flex items-center gap-3"><div className="text-right"><p className="num font-bold">{formatINR(o.amount)}</p><p className={cn('num text-xs', Number(o.unpaid) > 0 ? 'text-danger' : 'text-success')}>{Number(o.unpaid) > 0 ? `${formatINR(o.unpaid)} unpaid` : 'Paid'}</p></div>
                          {period.status === 'approved' && Number(o.unpaid) > 0 && <Button size="sm" variant="secondary" onClick={() => setPayTarget(o)}>Pay</Button>}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>

              {entries.length > 0 && (
                <Panel title="Entries" flush>
                  <div className="hidden md:block"><table className="w-full text-sm"><thead className="border-b border-stone-200 bg-stone-50 text-left"><tr>{['Date', 'Operator', 'Job', 'Hours', 'Rate', 'Amount', 'Status'].map((h, i) => <th key={h} className={cn('micro-label px-4 py-2.5', i >= 3 && i <= 5 && 'text-right')}>{h}</th>)}</tr></thead>
                    <tbody className="divide-y divide-stone-200/80">{entries.map((e) => (
                      <tr key={e.id}><td className="num px-4 py-2.5 text-xs">{formatDate(e.work_date)}</td><td className="px-4 py-2.5 font-semibold">{e.operator_name}</td><td className="px-4 py-2.5">{e.service_name}<span className="num ml-1 text-xs text-ink-muted">{e.booking_reference}</span></td>
                        <td className="num px-4 py-2.5 text-right">{formatNumber(e.approved_hours)}{Number(e.overtime_hours) > 0 && <span className="text-xs text-harvest-600"> ({formatNumber(e.overtime_hours)} OT)</span>}</td><td className="num px-4 py-2.5 text-right">{formatINR(e.rate)}</td><td className="num px-4 py-2.5 text-right font-bold">{formatINR(e.amount)}</td><td className="px-4 py-2.5"><Badge tone={e.status === 'paid' ? 'success' : e.status === 'approved' ? 'info' : 'warning'}>{e.status}</Badge></td></tr>))}</tbody></table></div>
                  <ul className="divide-y divide-stone-200 md:hidden">{entries.map((e) => (
                    <li key={e.id} className="flex items-start justify-between gap-3 p-3 text-sm"><div className="min-w-0"><p className="font-semibold">{e.operator_name}</p><p className="num text-xs text-ink-muted">{formatDate(e.work_date)} - {e.service_name} - {formatNumber(e.approved_hours)} h</p></div><div className="text-right"><p className="num font-bold">{formatINR(e.amount)}</p><Badge tone={e.status === 'paid' ? 'success' : e.status === 'approved' ? 'info' : 'warning'}>{e.status}</Badge></div></li>))}</ul>
                </Panel>
              )}
            </>
          )}
        </div>
      )}

      <NewPeriodDialog open={newOpen} onOpenChange={setNewOpen} onCreated={(p) => { setPeriodId(p.id); periods.reload({ silent: true }) }} />
      <PayWagesDialog open={payTarget !== undefined} onOpenChange={(o) => !o && setPayTarget(undefined)} period={period} operator={payTarget || null} onPaid={refresh} />
      <EarningsDrawer operatorId={earningsFor} onClose={() => setEarningsFor(null)} />
    </>
  )
}
