import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input, Select } from '../ui'
import { createFuelLog } from '../../services/fieldwork'
import { errorMessage, fieldErrors } from '../../utils/errors'
import { formatINR } from '../../utils/format'

const nowLocal = () => {
  const d = new Date()
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 16)
}

/** Manager adds a fill (e.g. from a pump slip). Total is derived from litres x price and shown live. */
export function AddFuelDialog({ open, onOpenChange, machines, onSaved }) {
  const [form, setForm] = useState({ equipment: '', litres: '', cost_per_litre: '', meter_reading: '', filled_at: nowLocal(), receipt_reference: '', notes: '' })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (open) { setForm((f) => ({ ...f, filled_at: nowLocal() })); setErrors({}) } }, [open])
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const total = useMemo(() => (Number(form.litres) > 0 && Number(form.cost_per_litre) > 0 ? Number(form.litres) * Number(form.cost_per_litre) : null), [form.litres, form.cost_per_litre])

  const submit = async (e) => {
    e.preventDefault()
    const errs = {}
    if (!form.equipment) errs.equipment = 'Choose the machine.'
    if (!(Number(form.litres) > 0)) errs.litres = 'Litres must be more than zero.'
    setErrors(errs)
    if (Object.keys(errs).length) return
    setSaving(true)
    try {
      await createFuelLog({
        equipment: Number(form.equipment), litres: form.litres, filled_at: new Date(form.filled_at).toISOString(),
        ...(form.cost_per_litre ? { cost_per_litre: form.cost_per_litre } : {}),
        ...(form.meter_reading ? { meter_reading: form.meter_reading } : {}),
        receipt_reference: form.receipt_reference, notes: form.notes,
      })
      toast.success('Fuel fill recorded')
      onOpenChange(false)
      setForm({ equipment: '', litres: '', cost_per_litre: '', meter_reading: '', filled_at: nowLocal(), receipt_reference: '', notes: '' })
      onSaved()
    } catch (err) {
      const fe = fieldErrors(err)
      setErrors(fe)
      if (!Object.keys(fe).length || fe._form) toast.error(fe._form || errorMessage(err))
    } finally { setSaving(false) }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Add diesel fill" description="Record a fill from a pump slip. Operators log their own fills from the phone workspace."
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="fuel-form" loading={saving}>Save fill</Button></>}>
      <form id="fuel-form" onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Machine" error={errors.equipment} required>
          <Select value={form.equipment} onChange={set('equipment')} placeholder="Choose machine" options={machines.map((m) => ({ value: m.id, label: `${m.code} · ${m.name}` }))} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Litres" error={errors.litres} required><Input value={form.litres} onChange={set('litres')} inputMode="decimal" /></Field>
          <Field label="Price per litre (Rs)" error={errors.cost_per_litre} hint="Leave empty to use the machine's last price."><Input value={form.cost_per_litre} onChange={set('cost_per_litre')} inputMode="decimal" /></Field>
        </div>
        {total != null && <p className="rounded-md bg-stone-100 px-3 py-2 text-sm text-ink-soft">Total <b className="num text-ink">{formatINR(total)}</b> (litres x price, calculated by the server again on save)</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Hour meter" error={errors.meter_reading} hint="Needed to measure litres per hour."><Input value={form.meter_reading} onChange={set('meter_reading')} inputMode="decimal" /></Field>
          <Field label="Date and time" error={errors.filled_at}><Input type="datetime-local" value={form.filled_at} onChange={set('filled_at')} /></Field>
        </div>
        <Field label="Receipt / slip number" error={errors.receipt_reference}><Input value={form.receipt_reference} onChange={set('receipt_reference')} /></Field>
        <Field label="Notes" error={errors.notes}><Input value={form.notes} onChange={set('notes')} /></Field>
      </form>
    </Dialog>
  )
}
