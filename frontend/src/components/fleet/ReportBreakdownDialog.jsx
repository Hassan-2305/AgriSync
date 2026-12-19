import { useState } from 'react'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input, Select, Textarea } from '../ui'
import { reportBreakdown } from '../../services/fleet'
import { errorMessage, fieldErrors } from '../../utils/errors'

const SEVERITIES = [{ value: 'minor', label: 'Minor - can wait' }, { value: 'major', label: 'Major - machine stopped' }, { value: 'critical', label: 'Critical - safety / total failure' }]

/** Report a breakdown. Creates the incident + work order and (server-side) a recovery proposal; nothing is rescheduled until a manager approves. */
export function ReportBreakdownDialog({ open, onOpenChange, machines, preset, onReported }) {
  const [form, setForm] = useState({ equipment: '', description: '', severity: 'major', location_text: '', photo: null })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const equipmentId = form.equipment || preset?.id || ''

  const submit = async (e) => {
    e.preventDefault()
    setSaving(true); setErrors({})
    try {
      const body = new FormData()
      body.append('equipment', equipmentId)
      body.append('description', form.description)
      body.append('severity', form.severity)
      if (form.location_text) body.append('location_text', form.location_text)
      if (form.photo) body.append('photo', form.photo)
      const res = await reportBreakdown(body)
      toast.success(res.created ? `Breakdown logged. ${res.affected_count} booking(s) affected.` : 'This machine already has an open breakdown.')
      onOpenChange(false)
      setForm({ equipment: '', description: '', severity: 'major', location_text: '', photo: null })
      onReported(res)
    } catch (err) {
      const fe = fieldErrors(err)
      setErrors(fe)
      if (!Object.keys(fe).length || fe._form) toast.error(fe._form || errorMessage(err))
    } finally { setSaving(false) }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Report a breakdown"
      description="The machine is taken out of booking immediately. A recovery plan is prepared for you to review; nothing is rescheduled until you approve it."
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="breakdown-form" variant="danger" loading={saving}>Report breakdown</Button></>}>
      <form id="breakdown-form" onSubmit={submit} className="space-y-4">
        <Field label="Machine" error={errors.equipment} required>
          <Select value={equipmentId} onChange={set('equipment')} placeholder="Choose the machine"
            options={machines.filter((m) => !m.open_incident).map((m) => ({ value: m.id, label: `${m.code} - ${m.name}` }))} />
        </Field>
        <Field label="What happened?" error={errors.description} required hint="E.g. snapped belt, hydraulic leak, engine will not start">
          <Textarea rows={3} value={form.description} onChange={set('description')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Severity" error={errors.severity}><Select value={form.severity} onChange={set('severity')} options={SEVERITIES} /></Field>
          <Field label="Where is the machine?" error={errors.location_text}><Input value={form.location_text} onChange={set('location_text')} placeholder="Field / village / road" /></Field>
        </div>
        <Field label="Photo (optional)" error={errors.photo}>
          <Input type="file" accept="image/*" onChange={(e) => setForm((f) => ({ ...f, photo: e.target.files?.[0] ?? null }))} />
        </Field>
      </form>
    </Dialog>
  )
}
