import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ArrowRight, Check, CheckCircle2, ChevronDown, Clock, Copy, MessageSquareText, OctagonAlert, RefreshCw, Siren, TriangleAlert } from 'lucide-react'
import { Badge, Button, ConfirmDialog, Dialog, EmptyState, ErrorState, Field, Input, Panel, Skeleton, Textarea } from '../ui'
import { useAsync } from '../../hooks/useAsync'
import {
  approveProposal, buildRecoveryProposal, getRecoveryProposal, listIncidents, rejectProposal, resolveIncident, setIncidentStatus,
} from '../../services/fleet'
import { errorMessage } from '../../utils/errors'
import { formatNumber } from '../../utils/format'
import { cn } from '../../utils/cn'
import { INCIDENT_STEPS, SEVERITY, delayText, span, stamp } from './fleetMeta'

/* ------------------------------------------------------------------ before / after */
function AssignmentColumn({ title, a, tone }) {
  return (
    <div className={cn('min-w-0 rounded-md border p-3', tone === 'after' ? 'border-leaf-300 bg-leaf-50/50' : 'border-stone-200 bg-stone-50')}>
      <p className="micro-label">{title}</p>
      {a ? (
        <>
          <p className="num mt-1 text-sm font-semibold text-ink">{span(a)}</p>
          <p className="mt-1 text-xs text-ink-soft">{a.equipment.map((m) => m.code).join(' + ')}</p>
          <p className="text-xs text-ink-muted">{a.operator ? `Operator: ${a.operator.name}` : 'No operator needed'}</p>
        </>
      ) : <p className="mt-1 text-sm text-ink-muted">No replacement found</p>}
    </div>
  )
}

function ReasonList({ reasons }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-3">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="flex items-center gap-1.5 text-xs font-semibold text-forest-700 hover:text-forest-900">
        <ChevronDown className={cn('h-3.5 w-3.5 transition-transform duration-150', open && 'rotate-180')} aria-hidden />
        {open ? 'Hide' : 'Show'} why ({reasons.length} notes from the search)
      </button>
      {open && (
        <ul className="mt-2 space-y-1 rounded bg-stone-50 p-3 text-xs leading-relaxed text-ink-soft">
          {reasons.map((r, i) => <li key={i} className={r.startsWith('  ') ? 'pl-4 text-ink-muted' : ''}>{r.trim()}</li>)}
        </ul>
      )}
    </div>
  )
}

const APPLY = { applied: { tone: 'success', label: 'Applied' }, failed: { tone: 'danger', label: 'Failed revalidation' }, skipped: { tone: 'neutral', label: 'Not applied' } }

function ItemCard({ item, locked, doneValue, onDone }) {
  const ok = item.outcome === 'recoverable'
  return (
    <article className={cn('rounded-md border bg-white p-4', ok ? 'border-stone-200' : 'border-danger-border')}>
      <header className="flex flex-wrap items-center gap-2">
        <span className="font-kpi text-base">{item.booking_reference}</span>
        <span className="text-sm text-ink-soft">{item.farmer} - {item.service}</span>
        <span className="ml-auto flex flex-wrap items-center gap-1.5">
          <Badge tone={item.phase === 'active' ? 'warning' : 'info'}>{item.phase === 'active' ? 'In progress' : 'Upcoming'}</Badge>
          <Badge tone={ok ? 'success' : 'danger'} dot>{ok ? 'Recoverable' : 'Unresolved'}</Badge>
          {item.apply_status !== 'pending' && <Badge tone={APPLY[item.apply_status].tone}>{APPLY[item.apply_status].label}</Badge>}
        </span>
      </header>

      <div className="mt-3 grid grid-cols-1 items-stretch gap-2 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <AssignmentColumn title="Before (as booked)" a={item.original} />
        <ArrowRight className="hidden h-5 w-5 self-center text-ink-faint md:block" aria-hidden />
        <AssignmentColumn title="After (recommended)" a={item.replacement} tone="after" />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        {ok && <Badge tone={item.delay_minutes ? 'warning' : 'success'}><Clock className="h-3 w-3" aria-hidden />{delayText(item.delay_minutes)}</Badge>}
        {item.strategy && item.strategy !== 'none' && <Badge>{{ substitute: 'Swap broken machine', reschedule: 'Move to later slot', replan: 'Re-plan machines', continuation: 'Continue remaining work' }[item.strategy]}</Badge>}
        {item.needed_by && <span className="text-ink-muted">Farmer needs it by {stamp(item.needed_by).split(',')[0]}</span>}
      </div>

      {item.phase === 'active' && (
        <div className="mt-3 rounded border border-harvest-300 bg-harvest-50/60 p-3 text-sm">
          <p className="font-semibold text-ink">Work already done is kept and billed</p>
          <p className="mt-0.5 text-xs text-ink-soft">
            <span className="num">{formatNumber(item.done_quantity)}</span> of <span className="num">{formatNumber(item.quantity)}</span> done - source: {item.done_source}.
            Only <span className="num font-semibold">{formatNumber(item.remaining_quantity)}</span> remains to be planned as a linked booking.
          </p>
          {!locked && (
            <label className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-soft">
              Correct the completed quantity:
              <Input className="h-9 w-28" type="number" min="0" step="0.1" inputMode="decimal" aria-label={`Completed quantity for ${item.booking_reference}`}
                value={doneValue ?? ''} onChange={(e) => onDone(item.booking, e.target.value)} placeholder={String(item.done_quantity)} />
              <span className="text-ink-muted">then press Re-plan above</span>
            </label>
          )}
        </div>
      )}
      {item.apply_message && <p className={cn('mt-3 text-sm', item.apply_status === 'failed' ? 'text-danger' : 'text-ink-soft')}>{item.apply_message}</p>}
      <ReasonList reasons={item.reasons} />
    </article>
  )
}

/* ------------------------------------------------------------------ proposal */
function WaitingFarmers({ list }) {
  if (!list?.length) return null
  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); toast.success('Message copied') } catch { toast.error('Could not copy') }
  }
  return (
    <Panel title="Farmers waiting" caption="Draft messages - not sent (no SMS/WhatsApp integration)">
      <ul className="space-y-3">
        {list.map((f) => (
          <li key={f.farmer_id} className="rounded-md border border-stone-200 p-3">
            <p className="text-sm font-semibold text-ink">{f.farmer} <span className="num font-normal text-ink-muted">{f.phone}</span></p>
            {f.messages.map((m) => (
              <div key={m.booking} className="mt-2 flex items-start gap-2">
                <MessageSquareText className="mt-0.5 h-4 w-4 shrink-0 text-ink-faint" aria-hidden />
                <p className="min-w-0 flex-1 text-sm text-ink-soft">{m.text}</p>
                <Button size="icon" variant="ghost" aria-label={`Copy message for ${f.farmer}`} onClick={() => copy(m.text)}><Copy className="h-4 w-4" /></Button>
              </div>
            ))}
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function ProposalView({ incident, onChanged }) {
  const { data: proposal, loading, error, reload } = useAsync(
    () => getRecoveryProposal(incident.id).catch((e) => (e?.response?.status === 404 ? null : Promise.reject(e))), [incident.id, incident.status])
  const [overrides, setOverrides] = useState({})
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  useEffect(() => setOverrides({}), [incident.id])

  const run = async (fn, okMsg) => {
    setBusy(true)
    try { const res = await fn(); if (okMsg) toast.success(okMsg(res)); await reload({ silent: true }); onChanged() } catch (err) { toast.error(errorMessage(err)) } finally { setBusy(false) }
  }
  const replan = () => run(() => buildRecoveryProposal(incident.id, Object.fromEntries(Object.entries(overrides).filter(([, v]) => v !== ''))), () => 'Recovery plan refreshed')

  if (loading && !proposal) return <Skeleton className="h-40" />
  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!proposal) {
    return (
      <Panel>
        <EmptyState icon={Siren} title="No recovery plan yet" description="Search for replacement machines, operators and time slots for every affected booking."
          action={<Button loading={busy} onClick={replan}>Build recovery plan</Button>} />
      </Panel>
    )
  }
  const s = proposal.summary
  const locked = proposal.status !== 'proposed'
  const recoverable = proposal.items.filter((i) => i.outcome === 'recoverable').length
  return (
    <div className="space-y-4">
      <Panel title="Recovery plan" caption={`Proposal #${proposal.id}`} action={<Badge tone={{ proposed: 'info', approved: 'success', partially_applied: 'warning', rejected: 'neutral' }[proposal.status]} dot>{proposal.status.replace('_', ' ')}</Badge>}>
        {s.affected === 0 ? (
          <p className="text-sm text-ink-soft">No active or upcoming bookings were using this machine, so nothing needs to be rescued.</p>
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {[['Affected bookings', s.affected], ['Recoverable', s.recoverable], ['Unresolved', s.unresolved], ['Longest delay', s.max_delay_minutes ? delayText(s.max_delay_minutes).replace(' later', '') : 'None']].map(([k, v]) => (
                <div key={k}><dt className="micro-label">{k}</dt><dd className={cn('font-kpi mt-1 text-2xl leading-none', k === 'Unresolved' && v > 0 && 'text-danger')}>{v}</dd></div>
              ))}
            </dl>
            <p className="mt-3 text-xs text-ink-muted">This is a proposal only. Live bookings change only when a manager approves. Travel time between jobs is not modelled.</p>
          </>
        )}
        {!locked && (
          <div className="mt-4 flex flex-wrap gap-2">
            {recoverable > 0 && <Button icon={<Check className="h-4 w-4" />} loading={busy} onClick={() => setConfirm(true)}>Approve recovery plan</Button>}
            <Button variant="secondary" icon={<RefreshCw className="h-4 w-4" />} loading={busy} onClick={replan}>Re-plan with current availability</Button>
            <Button variant="ghost" disabled={busy} onClick={() => run(() => rejectProposal(proposal.id), () => 'Proposal rejected')}>Reject</Button>
          </div>
        )}
        {proposal.apply_report?.applied !== undefined && (
          <p className="mt-3 flex items-center gap-1.5 text-sm text-ink-soft"><CheckCircle2 className="h-4 w-4 text-success" aria-hidden />
            Applied {proposal.apply_report.applied}, failed revalidation {proposal.apply_report.failed}, left unchanged {proposal.apply_report.skipped}.</p>
        )}
      </Panel>
      <div className="space-y-3">
        {proposal.items.map((it) => <ItemCard key={it.id} item={it} locked={locked} doneValue={overrides[it.booking]} onDone={(b, v) => setOverrides((o) => ({ ...o, [b]: v }))} />)}
      </div>
      <WaitingFarmers list={proposal.waiting_farmers} />
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} loading={busy} tone="primary" confirmLabel="Approve and apply"
        title="Apply this recovery plan?"
        description={`${recoverable} booking(s) will be moved to their recommended replacement. Each one is re-checked against live availability first; any that no longer fit are reported and left unchanged.`}
        onConfirm={async () => { await run(() => approveProposal(proposal.id), (r) => `Applied ${r.apply_report.applied}, failed ${r.apply_report.failed}`); setConfirm(false) }} />
    </div>
  )
}

/* ------------------------------------------------------------------ incident workflow */
function Stepper({ status }) {
  const idx = INCIDENT_STEPS.findIndex((s) => s.key === status)
  return (
    <ol className="flex items-center gap-1 overflow-x-auto pb-1" aria-label="Repair progress">
      {INCIDENT_STEPS.map((s, i) => (
        <li key={s.key} className="flex shrink-0 items-center gap-1">
          <span className={cn('flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-semibold', i < idx ? 'bg-leaf-100 text-forest-700' : i === idx ? 'bg-forest text-white' : 'bg-stone-100 text-ink-muted')}
            aria-current={i === idx ? 'step' : undefined}>{i < idx && <Check className="h-3 w-3" aria-hidden />}{s.label}</span>
          {i < INCIDENT_STEPS.length - 1 && <span className="h-px w-3 bg-stone-300" aria-hidden />}
        </li>
      ))}
    </ol>
  )
}

function IncidentPanel({ incident, onChanged }) {
  const [notes, setNotes] = useState(incident.mechanic_notes || '')
  const [busy, setBusy] = useState(false)
  const [resolveOpen, setResolveOpen] = useState(false)
  const [resolution, setResolution] = useState({ resolution_notes: '', actual_cost: '' })
  useEffect(() => setNotes(incident.mechanic_notes || ''), [incident.id, incident.mechanic_notes])
  const shortages = incident.order_summary?.shortages ?? []
  const open = incident.status !== 'resolved'

  const move = async (status) => {
    setBusy(true)
    try { await setIncidentStatus(incident.id, status, notes); toast.success('Status updated'); onChanged() } catch (err) { toast.error(errorMessage(err)); onChanged() } finally { setBusy(false) }
  }
  const resolve = async () => {
    setBusy(true)
    try {
      await resolveIncident(incident.id, { resolution_notes: resolution.resolution_notes, actual_cost: resolution.actual_cost || undefined })
      toast.success('Breakdown resolved - machine is back in service'); setResolveOpen(false); onChanged()
    } catch (err) { toast.error(errorMessage(err)) } finally { setBusy(false) }
  }

  return (
    <Panel title={`${incident.reference} - ${incident.equipment_code}`} caption="Mechanic workflow" action={<Badge tone={SEVERITY[incident.severity].tone}>{SEVERITY[incident.severity].label}</Badge>}>
      <div className="space-y-4">
        <div>
          <p className="text-sm text-ink">{incident.description}</p>
          <p className="mt-1 text-xs text-ink-muted">Reported {stamp(incident.reported_at)}{incident.reported_by_name && ` by ${incident.reported_by_name}`}{incident.location_text && ` - ${incident.location_text}`}</p>
          {incident.photo && <a href={incident.photo} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs font-semibold text-forest-700 underline">View photo</a>}
        </div>
        <Stepper status={incident.status} />
        {shortages.length > 0 && open && (
          <div role="alert" className="flex items-start gap-2 rounded-md border border-warning-border bg-warning-soft p-3 text-sm">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
            <p className="text-ink-soft"><b className="text-ink">Repair delayed:</b> waiting for {shortages.map((s) => `${s.part} (need ${s.required}, have ${s.in_stock})`).join('; ')}.</p>
          </div>
        )}
        {open && (
          <>
            <Field label="Mechanic notes"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
            <div className="flex flex-wrap gap-2">
              {incident.status === 'reported' && <Button variant="secondary" loading={busy} onClick={() => move('diagnosing')}>Start diagnosis</Button>}
              {['reported', 'diagnosing'].includes(incident.status) && <Button variant="secondary" loading={busy} onClick={() => move('awaiting_parts')}>Mark awaiting parts</Button>}
              {incident.status !== 'repairing' && <Button variant="secondary" loading={busy} onClick={() => move('repairing')}>Start repair</Button>}
              <Button loading={busy} icon={<CheckCircle2 className="h-4 w-4" />} onClick={() => setResolveOpen(true)}>Resolve</Button>
              <Button variant="ghost" loading={busy} onClick={() => move(incident.status)}>Save notes</Button>
            </div>
          </>
        )}
        {!open && incident.mechanic_notes && <p className="rounded bg-stone-50 p-3 text-sm text-ink-soft">{incident.mechanic_notes}</p>}
      </div>
      <Dialog open={resolveOpen} onOpenChange={setResolveOpen} title="Resolve breakdown" size="sm"
        description="Required parts are taken out of stock and the machine returns to service."
        footer={<><Button variant="secondary" onClick={() => setResolveOpen(false)}>Cancel</Button><Button loading={busy} onClick={resolve}>Resolve and restore machine</Button></>}>
        <div className="space-y-4">
          <Field label="Resolution notes"><Textarea rows={3} value={resolution.resolution_notes} onChange={(e) => setResolution((r) => ({ ...r, resolution_notes: e.target.value }))} /></Field>
          <Field label="Actual cost (rupees)" hint="Leave blank to use the cost of the parts used"><Input type="number" min="0" inputMode="decimal" value={resolution.actual_cost} onChange={(e) => setResolution((r) => ({ ...r, actual_cost: e.target.value }))} /></Field>
        </div>
      </Dialog>
    </Panel>
  )
}

/* ------------------------------------------------------------------ workspace */
export function RecoveryWorkspace({ selectedId, onSelect, onReport, onChanged, refreshKey }) {
  const { data, loading, error, reload } = useAsync(() => listIncidents(), [refreshKey])
  const incidents = useMemo(() => data ?? [], [data])
  const sorted = useMemo(() => [...incidents].sort((a, b) => (a.status === 'resolved') - (b.status === 'resolved') || new Date(b.reported_at) - new Date(a.reported_at)), [incidents])
  const current = sorted.find((i) => i.id === selectedId) ?? sorted.find((i) => i.status !== 'resolved') ?? sorted[0]
  const changed = () => { reload({ silent: true }); onChanged() }

  if (loading && !data) return <Skeleton className="h-72" />
  if (error) return <Panel><ErrorState message={error} onRetry={reload} /></Panel>

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <aside className="space-y-3" aria-label="Breakdown incidents">
        <Button variant="danger" className="w-full" icon={<OctagonAlert className="h-4 w-4" />} onClick={() => onReport()}>Report a breakdown</Button>
        {sorted.length === 0 ? <Panel><EmptyState icon={CheckCircle2} title="No breakdowns" description="When a machine fails, report it here and a recovery plan is prepared." /></Panel> : (
          <ul className="space-y-2">
            {sorted.map((i) => (
              <li key={i.id}>
                <button type="button" onClick={() => onSelect(i.id)} aria-current={current?.id === i.id}
                  className={cn('w-full rounded-md border p-3 text-left transition-colors duration-150', current?.id === i.id ? 'border-forest bg-forest-50' : 'border-stone-200 bg-white hover:border-stone-300')}>
                  <div className="flex items-center justify-between gap-2"><span className="font-kpi text-sm">{i.equipment_code}</span>
                    <Badge tone={i.status === 'resolved' ? 'success' : SEVERITY[i.severity].tone} dot>{i.status === 'resolved' ? 'Resolved' : i.status.replace('_', ' ')}</Badge></div>
                  <p className="mt-1 line-clamp-2 text-xs text-ink-soft">{i.description}</p>
                  <p className="num mt-1 text-[11px] text-ink-muted">{i.reference} - {stamp(i.reported_at)}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
      <div className="min-w-0 space-y-4">
        {!current ? (
          <Panel><EmptyState icon={Siren} title="Breakdown recovery workspace" description="Choose an incident, or report a breakdown to see the affected bookings, replacement options and a before/after schedule." /></Panel>
        ) : (
          <>
            <IncidentPanel incident={current} onChanged={changed} />
            {current.status !== 'resolved' ? (
              <>
                <Panel title="Affected bookings" caption={`${current.affected_bookings.length} on this machine`} >
                  {current.affected_bookings.length === 0 ? <p className="text-sm text-ink-muted">No active or upcoming bookings are using this machine.</p> : (
                    <ul className="divide-y divide-stone-100">
                      {current.affected_bookings.map((b) => (
                        <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                          <span className="font-kpi">{b.reference}</span><span className="text-ink-soft">{b.farmer} - {b.service}</span>
                          <span className="num text-xs text-ink-muted sm:ml-auto">{stamp(b.start)}</span>
                          <Badge tone={b.phase === 'active' ? 'warning' : 'info'}>{b.phase === 'active' ? 'In progress' : 'Upcoming'}</Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
                <ProposalView incident={current} onChanged={changed} />
              </>
            ) : <Panel><p className="text-sm text-ink-soft">Resolved {stamp(current.resolved_at)}. The machine is back in service.</p></Panel>}
          </>
        )}
      </div>
    </div>
  )
}
