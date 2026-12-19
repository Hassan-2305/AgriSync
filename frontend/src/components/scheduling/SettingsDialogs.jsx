import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Trash2 } from 'lucide-react'
import { Button, Dialog, EmptyState, Field, Input, Select, Skeleton } from '../ui'
import { createLeave, deleteLeave, getSchedulingConfig, listLeaves, updateSchedulingConfig } from '../../services/scheduling'
import { errorMessage } from '../../utils/errors'
import { formatDate, todayISO } from '../../utils/format'

const WEIGHTS = [
  ['weight_load', 'Spread the load', 'Penalty per job a machine/operator already holds. Higher spreads wear more evenly.'],
  ['weight_travel', 'Shorter travel', 'Penalty per estimated km to reach the field.'],
  ['weight_idle', 'Less idle time', 'Penalty per idle hour before the job on the same day.'],
  ['weight_group', 'Group by village', 'Bonus for continuing straight after a job in the same village.'],
]

/** Live Autopilot preferences. They only RANK options that already satisfy every hard rule. */
export function AutopilotSettingsDialog({ open, onClose, onSaved }) {
  const [cfg, setCfg] = useState(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (open) { setCfg(null); getSchedulingConfig().then(setCfg).catch((e) => toast.error(errorMessage(e))) } }, [open])
  const set = (k, v) => setCfg((c) => ({ ...c, [k]: v }))
  const save = async () => {
    setSaving(true)
    try { const { updated_at, ...body } = cfg; await updateSchedulingConfig(body); toast.success('Autopilot preferences saved'); onSaved?.(); onClose() }
    catch (e) { toast.error(errorMessage(e)) } finally { setSaving(false) }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} size="md" title="Autopilot preferences"
      description="Hard rules (availability, compatibility, skills, leave, maintenance, weather, travel) can never be overridden by these." footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={saving} disabled={!cfg} onClick={save}>Save</Button></>}>
      {!cfg ? <Skeleton className="h-48" /> : (
        <div className="space-y-4">
          <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 h-4 w-4 accent-forest" checked={cfg.urgency_enabled} onChange={(e) => set('urgency_enabled', e.target.checked)} />
            <span><span className="font-semibold">Serve urgent requests first</span><br /><span className="text-xs text-ink-muted">Critical and high urgency go ahead of first-come-first-served, with the reason shown.</span></span></label>
          <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 h-4 w-4 accent-forest" checked={cfg.travel_buffer_enabled} onChange={(e) => set('travel_buffer_enabled', e.target.checked)} />
            <span><span className="font-semibold">Require travel time between jobs</span><br /><span className="text-xs text-ink-muted">Estimated from straight-line distance at the average speed. Not road routing.</span></span></label>
          <Field label="Anti-starvation (hours)" hint="A request waiting this long gains one urgency level. 0 turns it off."><Input type="number" min="0" value={cfg.aging_hours} onChange={(e) => set('aging_hours', Number(e.target.value))} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            {WEIGHTS.map(([k, label, hint]) => <Field key={k} label={label} hint={hint}><Input type="number" min="0" max="100" step="0.1" value={cfg[k]} onChange={(e) => set(k, Number(e.target.value))} /></Field>)}
          </div>
        </div>
      )}
    </Dialog>
  )
}

/** Add / remove operator leave. Leave blocks the operator on those dates for every allocation. */
export function LeaveDialog({ open, onClose, operators, onChanged }) {
  const [rows, setRows] = useState(null)
  const [form, setForm] = useState({ operator: '', start_date: todayISO(), end_date: todayISO(), reason: '' })
  const [saving, setSaving] = useState(false)
  const load = () => listLeaves().then(setRows).catch((e) => toast.error(errorMessage(e)))
  useEffect(() => { if (open) { setRows(null); load() } }, [open])
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const add = async (e) => {
    e.preventDefault(); setSaving(true)
    try { await createLeave({ ...form, operator: Number(form.operator) }); toast.success('Leave added'); setForm((f) => ({ ...f, reason: '' })); await load(); onChanged?.() }
    catch (err) { toast.error(errorMessage(err)) } finally { setSaving(false) }
  }
  const remove = async (id) => { try { await deleteLeave(id); await load(); onChanged?.() } catch (err) { toast.error(errorMessage(err)) } }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} size="lg" title="Operator leave" description="An operator on leave is never scheduled on those dates. Existing bookings that clash show up as conflicts in Autopilot." footer={<Button onClick={onClose}>Done</Button>}>
      <form onSubmit={add} className="grid gap-3 rounded-lg border border-stone-200 bg-stone-50 p-4 sm:grid-cols-[1.4fr_1fr_1fr]">
        <Field label="Operator" required><Select value={form.operator} onChange={set('operator')} placeholder="Choose" options={(operators ?? []).filter((o) => o.is_active).map((o) => ({ value: o.id, label: o.name }))} /></Field>
        <Field label="From"><Input type="date" value={form.start_date} onChange={set('start_date')} /></Field>
        <Field label="To"><Input type="date" value={form.end_date} min={form.start_date} onChange={set('end_date')} /></Field>
        <div className="sm:col-span-3 flex flex-wrap items-end gap-3"><div className="min-w-0 flex-1"><Field label="Reason (optional)"><Input value={form.reason} onChange={set('reason')} maxLength={200} /></Field></div>
          <Button type="submit" loading={saving} disabled={!form.operator}>Add leave</Button></div>
      </form>
      <div className="mt-4">
        {!rows ? <Skeleton className="h-24" /> : rows.length === 0 ? <EmptyState title="No leave recorded" description="Add a leave above to see it as a block on the Operators rows." />
          : <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">{rows.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <span><span className="font-semibold">{l.operator_name}</span><span className="num text-ink-muted"> - {formatDate(l.start_date)} to {formatDate(l.end_date)}</span>{l.reason && <span className="text-ink-muted"> ({l.reason})</span>}</span>
              <Button variant="ghost" size="icon" aria-label={`Remove leave for ${l.operator_name}`} onClick={() => remove(l.id)}><Trash2 className="h-4 w-4" /></Button>
            </li>))}</ul>}
      </div>
    </Dialog>
  )
}
