import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ClipboardList, PackageX, Plus, Trash2, User } from 'lucide-react'
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, Panel, Select, Skeleton, Textarea } from '../ui'
import { useAsync } from '../../hooks/useAsync'
import { cancelWorkOrder, completeWorkOrder, createWorkOrder, listParts, listWorkOrders, startRepair } from '../../services/fleet'
import { errorMessage, fieldErrors } from '../../utils/errors'
import { formatINR } from '../../utils/format'
import { ORDER_KIND, ORDER_STATUS, PRIORITY, stamp } from './fleetMeta'

const COLUMNS = [
  { key: 'open', title: 'Open' }, { key: 'awaiting_parts', title: 'Awaiting parts' }, { key: 'in_repair', title: 'In repair' }, { key: 'completed', title: 'Completed' },
]
const PRIORITY_TONE = { low: 'neutral', normal: 'neutral', high: 'warning', urgent: 'danger' }
const EMPTY = { equipment: '', issue: '', kind: 'preventive', priority: 'normal', assigned_mechanic: '', estimated_cost: '' }

export function WorkOrderDialog({ open, onOpenChange, machines, preset, onSaved }) {
  const { data: parts } = useAsync(listParts, [], { enabled: open })
  const [form, setForm] = useState(EMPTY)
  const [lines, setLines] = useState([])
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const equipmentId = form.equipment || preset?.id || ''

  const submit = async (e) => {
    e.preventDefault()
    setSaving(true); setErrors({})
    try {
      await createWorkOrder({
        ...form, equipment: equipmentId, estimated_cost: form.estimated_cost || 0,
        issue: form.issue || (preset ? `Scheduled service for ${preset.code}` : ''),
        parts: lines.filter((l) => l.part && Number(l.quantity) > 0).map((l) => ({ part: Number(l.part), quantity: Number(l.quantity) })),
      })
      toast.success('Work order created')
      onOpenChange(false); setLines([]); setForm(EMPTY); onSaved()
    } catch (err) {
      const fe = fieldErrors(err); setErrors(fe)
      if (!Object.keys(fe).length || fe._form) toast.error(fe._form || errorMessage(err))
    } finally { setSaving(false) }
  }
  const compatible = (parts ?? []).filter((p) => !equipmentId || p.compatible_equipment.includes(Number(equipmentId)))

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="New work order" size="lg" description="Preventive service, inspection or repair, with the parts it needs."
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="wo-form" loading={saving}>Create work order</Button></>}>
      <form id="wo-form" onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Machine" error={errors.equipment} required><Select value={equipmentId} onChange={set('equipment')} placeholder="Choose machine" options={machines.map((m) => ({ value: m.id, label: `${m.code} - ${m.name}` }))} /></Field>
          <Field label="Type" error={errors.kind}><Select value={form.kind} onChange={set('kind')} options={Object.entries(ORDER_KIND).map(([value, label]) => ({ value, label }))} /></Field>
        </div>
        <Field label="Work to do" error={errors.issue} required><Textarea rows={2} value={form.issue} onChange={set('issue')} placeholder={preset ? `Scheduled service for ${preset.code}` : ''} /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Priority"><Select value={form.priority} onChange={set('priority')} options={Object.entries(PRIORITY).map(([value, label]) => ({ value, label }))} /></Field>
          <Field label="Mechanic"><Input value={form.assigned_mechanic} onChange={set('assigned_mechanic')} /></Field>
          <Field label="Estimated cost" error={errors.estimated_cost}><Input type="number" min="0" inputMode="decimal" value={form.estimated_cost} onChange={set('estimated_cost')} /></Field>
        </div>
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-ink">Parts needed</legend>
          {lines.map((l, i) => (
            <div key={i} className="mb-2 flex gap-2">
              <Select aria-label="Part" className="min-w-0 flex-1" value={l.part} placeholder="Choose part" onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, part: e.target.value } : x)))}
                options={compatible.map((p) => ({ value: p.id, label: `${p.name} (${p.stock} in stock)` }))} />
              <Input aria-label="Quantity" className="w-20" type="number" min="1" value={l.quantity} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} />
              <Button type="button" size="icon" variant="ghost" aria-label="Remove part" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          <Button type="button" size="sm" variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => setLines((ls) => [...ls, { part: '', quantity: 1 }])}>Add part</Button>
        </fieldset>
      </form>
    </Dialog>
  )
}

function OrderCard({ o, onAct, busy }) {
  return (
    <article className="rounded-md border border-stone-200 bg-white p-3">
      <div className="flex items-center justify-between gap-2"><span className="font-kpi text-sm">{o.equipment_code}</span><Badge tone={PRIORITY_TONE[o.priority]}>{PRIORITY[o.priority]}</Badge></div>
      <p className="mt-1 line-clamp-3 text-sm text-ink">{o.issue}</p>
      <p className="mt-1 text-xs text-ink-muted">{o.reference} - {ORDER_KIND[o.kind]}</p>
      {o.assigned_mechanic && <p className="mt-1 flex items-center gap-1 text-xs text-ink-muted"><User className="h-3 w-3" aria-hidden />{o.assigned_mechanic}</p>}
      {o.shortages.length > 0 && (
        <p className="mt-2 flex items-start gap-1.5 rounded bg-warning-soft px-2 py-1.5 text-xs text-warning"><PackageX className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
          Waiting for {o.shortages.map((s) => `${s.part} (short ${s.short})`).join(', ')}</p>
      )}
      {o.parts.length > 0 && o.shortages.length === 0 && o.status !== 'completed' && <p className="mt-2 text-xs text-ink-muted">Parts ready: {o.parts.map((p) => `${p.quantity} x ${p.part_name}`).join(', ')}</p>}
      <p className="num mt-2 text-xs text-ink-muted">{o.status === 'completed' ? `Done ${stamp(o.completed_at)} - ${formatINR(o.actual_cost)}` : `Opened ${stamp(o.opened_at)}${Number(o.estimated_cost) ? ` - est. ${formatINR(o.estimated_cost)}` : ''}`}</p>
      {o.status !== 'completed' && o.status !== 'cancelled' && (
        <div className="mt-3 flex flex-wrap gap-2">
          {o.status !== 'in_repair' && <Button size="sm" variant="secondary" disabled={busy} onClick={() => onAct('start', o)}>Start repair</Button>}
          <Button size="sm" disabled={busy} onClick={() => onAct('complete', o)}>Complete</Button>
          {!o.incident && <Button size="sm" variant="ghost" disabled={busy} onClick={() => onAct('cancel', o)}>Cancel</Button>}
        </div>
      )}
    </article>
  )
}

export function WorkOrdersBoard({ refreshKey, onChanged, onNew }) {
  const { data, loading, error, reload } = useAsync(() => listWorkOrders(), [refreshKey])
  const [busy, setBusy] = useState(false)
  const [completing, setCompleting] = useState(null)
  const [done, setDone] = useState({ resolution_notes: '', actual_cost: '' })
  const orders = useMemo(() => data ?? [], [data])
  const byStatus = (k) => orders.filter((o) => o.status === k).slice(0, k === 'completed' ? 8 : 100)

  const act = async (kind, o) => {
    if (kind === 'complete') { setCompleting(o); return }
    setBusy(true)
    try {
      if (kind === 'start') {
        const r = await startRepair(o.id)
        if (r.blocked) toast.warning(`Waiting for parts: ${r.shortages.map((s) => `${s.part} (short ${s.short})`).join(', ')}`)
        else toast.success('Repair started')
      } else { await cancelWorkOrder(o.id); toast.success('Work order cancelled') }
      reload({ silent: true }); onChanged()
    } catch (err) { toast.error(errorMessage(err)) } finally { setBusy(false) }
  }
  const finish = async () => {
    setBusy(true)
    try {
      await completeWorkOrder(completing.id, { resolution_notes: done.resolution_notes, actual_cost: done.actual_cost || undefined })
      toast.success('Work order completed'); setCompleting(null); setDone({ resolution_notes: '', actual_cost: '' }); reload({ silent: true }); onChanged()
    } catch (err) { toast.error(errorMessage(err)) } finally { setBusy(false) }
  }

  if (loading && !data) return <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-64" />)}</div>
  if (error) return <Panel><ErrorState message={error} onRetry={reload} /></Panel>
  if (!orders.length) return <Panel><EmptyState icon={ClipboardList} title="No work orders yet" description="Create one for a scheduled service or let a breakdown report open it for you." action={<Button onClick={onNew}>New work order</Button>} /></Panel>

  return (
    <>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((c) => (
          <section key={c.key} aria-label={c.title} className="min-w-0 rounded-md bg-stone-100/70 p-3">
            <h3 className="mb-3 flex items-center justify-between text-sm font-bold text-ink"><span>{c.title}</span><Badge tone={ORDER_STATUS[c.key].tone}>{byStatus(c.key).length}</Badge></h3>
            <div className="space-y-3">{byStatus(c.key).map((o) => <OrderCard key={o.id} o={o} onAct={act} busy={busy} />)}
              {!byStatus(c.key).length && <p className="px-1 py-6 text-center text-xs text-ink-faint">Nothing here</p>}</div>
          </section>
        ))}
      </div>
      <Dialog open={!!completing} onOpenChange={(o) => !o && setCompleting(null)} size="sm" title={`Complete ${completing?.reference ?? ''}`}
        description={completing?.kind === 'preventive' ? 'The service counters reset to the current engine hours.' : 'Required parts are taken out of stock and the machine returns to service.'}
        footer={<><Button variant="secondary" onClick={() => setCompleting(null)}>Cancel</Button><Button loading={busy} onClick={finish}>Complete work order</Button></>}>
        <div className="space-y-4">
          <Field label="Resolution notes"><Textarea rows={3} value={done.resolution_notes} onChange={(e) => setDone((d) => ({ ...d, resolution_notes: e.target.value }))} /></Field>
          <Field label="Actual cost (rupees)" hint="Blank = cost of parts used"><Input type="number" min="0" value={done.actual_cost} onChange={(e) => setDone((d) => ({ ...d, actual_cost: e.target.value }))} /></Field>
        </div>
      </Dialog>
    </>
  )
}
