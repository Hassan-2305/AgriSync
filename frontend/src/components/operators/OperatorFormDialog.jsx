import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input, Textarea } from '../ui'
import { createOperator, updateOperator } from '../../services/operators'
import { EQUIPMENT_CATEGORIES } from '../../utils/constants'
import { errorMessage, fieldErrors } from '../../utils/errors'
import { formatClock } from '../../utils/format'
import { CategoryIcon } from '../equipment/CategoryIcon'
import { AvailabilityStrip } from './AvailabilityStrip'

const EMPTY = { name: '', phone: '', skills: [], shift_start: '06:00', shift_end: '18:00', wage_rate: '', is_active: true, notes: '' }

const toForm = (o) => o ? {
  name: o.name, phone: o.phone ?? '', skills: o.skills ?? [], shift_start: formatClock(o.shift_start), shift_end: formatClock(o.shift_end),
  wage_rate: o.wage_rate ?? '', is_active: o.is_active, notes: o.notes ?? '',
} : EMPTY

/** Create (operator = null) or edit an operator. */
export function OperatorFormDialog({ open, onOpenChange, operator, onSaved }) {
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const editing = !!operator

  useEffect(() => {
    if (open) { setForm(toForm(operator)); setErrors({}) }
  }, [open, operator])

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const toggleSkill = (skill) => setForm((f) => ({ ...f, skills: f.skills.includes(skill) ? f.skills.filter((s) => s !== skill) : [...f.skills, skill] }))

  const validate = () => {
    const found = {}
    if (!form.name.trim()) found.name = 'Enter the operator name.'
    if (!form.shift_start) found.shift_start = 'Set the shift start.'
    if (!form.shift_end) found.shift_end = 'Set the shift end.'
    else if (form.shift_start && form.shift_end <= form.shift_start) found.shift_end = 'Shift end must be after shift start.'
    if (form.wage_rate !== '' && Number(form.wage_rate) < 0) found.wage_rate = 'Wage cannot be negative.'
    return found
  }

  const submit = async (e) => {
    e.preventDefault()
    const found = validate()
    setErrors(found)
    if (Object.keys(found).length) return
    setSaving(true)
    const payload = { ...form, name: form.name.trim(), wage_rate: form.wage_rate === '' ? null : form.wage_rate }
    try {
      const saved = editing ? await updateOperator(operator.id, payload) : await createOperator(payload)
      toast.success(editing ? `${saved.name} updated` : `${saved.name} added`)
      onOpenChange(false)
      onSaved(saved)
    } catch (err) {
      const fe = fieldErrors(err)
      setErrors(fe)
      if (!Object.keys(fe).length) toast.error(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      open={open} onOpenChange={onOpenChange} size="lg"
      title={editing ? `Edit ${operator.name}` : 'Add operator'}
      description="Skills decide which jobs this person can be scheduled on."
      footer={<>
        <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
        <Button type="submit" form="operator-form" loading={saving}>{editing ? 'Save changes' : 'Add operator'}</Button>
      </>}
    >
      <form id="operator-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        {errors._form && <p role="alert" className="rounded border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger sm:col-span-2">{errors._form}</p>}
        <Field label="Full name" error={errors.name} required><Input value={form.name} onChange={set('name')} autoComplete="off" autoFocus /></Field>
        <Field label="Phone" error={errors.phone}><Input value={form.phone} onChange={set('phone')} inputMode="tel" autoComplete="off" /></Field>

        <fieldset className="sm:col-span-2">
          <legend className="mb-1.5 text-xs font-semibold text-ink-soft">Skills</legend>
          <div className="flex flex-wrap gap-2">
            {Object.entries(EQUIPMENT_CATEGORIES).map(([key, label]) => (
              <label key={key} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-full border border-stone-300 px-3 text-sm transition-colors hover:border-stone-400 has-[:checked]:border-forest has-[:checked]:bg-forest-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-harvest">
                <input type="checkbox" className="h-4 w-4 accent-forest" checked={form.skills.includes(key)} onChange={() => toggleSkill(key)} /><CategoryIcon category={key} className="h-3.5 w-3.5 text-forest-500" />{label}
              </label>
            ))}
          </div>
          {errors.skills && <p role="alert" className="mt-1.5 text-xs font-medium text-danger">{errors.skills}</p>}
        </fieldset>

        <Field label="Shift start" error={errors.shift_start} required><Input type="time" value={form.shift_start} onChange={set('shift_start')} /></Field>
        <Field label="Shift end" error={errors.shift_end} required><Input type="time" value={form.shift_end} onChange={set('shift_end')} /></Field>
        {form.shift_start && form.shift_end && form.shift_end > form.shift_start && (
          <div className="sm:col-span-2"><p className="mb-1.5 text-xs font-semibold text-ink-soft">Shift on the 06-18 day</p><AvailabilityStrip mini operator={{ shift_start: form.shift_start, shift_end: form.shift_end, upcoming_reservations: [] }} /></div>
        )}
        <Field label="Wage rate (per hour)" error={errors.wage_rate} hint="In rupees. Optional."><Input type="number" min="0" step="1" inputMode="decimal" value={form.wage_rate} onChange={set('wage_rate')} /></Field>
        <div className="flex items-end">
          <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-forest" checked={form.is_active} onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))} />
            Active (can be scheduled)
          </label>
        </div>
        <Field label="Notes" error={errors.notes} className="sm:col-span-2"><Textarea value={form.notes} onChange={set('notes')} placeholder="Leave, preferences, languages..." /></Field>
      </form>
    </Dialog>
  )
}
