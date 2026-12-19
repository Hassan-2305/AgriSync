import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input, Select, Textarea } from '../ui'
import { createEquipment, updateEquipment } from '../../services/equipment'
import { EQUIPMENT_CATEGORIES } from '../../utils/constants'
import { errorMessage, fieldErrors } from '../../utils/errors'
import { cn } from '../../utils/cn'
import { ATTACHMENT_CATEGORIES, HATCH } from './equipmentUtils'
import { CategoryIcon } from './CategoryIcon'
import { ServiceGauge } from './ServiceGauge'

const EMPTY = { code: '', name: '', category: 'tractor', brand_model: '', status: 'available', engine_hours: '', next_service_hours: '', notes: '', compatible_tractors: [] }
const STATUS_OPTIONS = [{ value: 'available', label: 'Available' }, { value: 'maintenance', label: 'Under maintenance' }, { value: 'out_of_service', label: 'Out of service' }]

const toForm = (e) => e ? {
  code: e.code, name: e.name, category: e.category, brand_model: e.brand_model ?? '', status: e.status,
  engine_hours: e.engine_hours ?? '', next_service_hours: e.next_service_hours ?? '', notes: e.notes ?? '', compatible_tractors: e.compatible_tractors ?? [],
} : EMPTY

/** Create (equipment = null) or edit a machine. `tractors` = all tractors, used for the compatibility picker. */
export function EquipmentFormDialog({ open, onOpenChange, equipment, tractors, onSaved }) {
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const editing = !!equipment
  const isAttachment = ATTACHMENT_CATEGORIES.includes(form.category)

  useEffect(() => {
    if (open) { setForm(toForm(equipment)); setErrors({}) }
  }, [open, equipment])

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const toggleTractor = (id) => setForm((f) => ({
    ...f, compatible_tractors: f.compatible_tractors.includes(id) ? f.compatible_tractors.filter((t) => t !== id) : [...f.compatible_tractors, id],
  }))

  const validate = () => {
    const found = {}
    if (!form.code.trim()) found.code = 'Enter a code, for example TR-05.'
    if (!form.name.trim()) found.name = 'Enter a name.'
    if (form.engine_hours !== '' && Number(form.engine_hours) < 0) found.engine_hours = 'Engine hours cannot be negative.'
    if (form.next_service_hours !== '' && Number(form.next_service_hours) < 0) found.next_service_hours = 'Cannot be negative.'
    return found
  }

  const submit = async (e) => {
    e.preventDefault()
    const found = validate()
    setErrors(found)
    if (Object.keys(found).length) return
    setSaving(true)
    const payload = {
      ...form, code: form.code.trim(), name: form.name.trim(),
      engine_hours: form.engine_hours === '' ? null : form.engine_hours,
      next_service_hours: form.next_service_hours === '' ? null : form.next_service_hours,
      compatible_tractors: isAttachment ? form.compatible_tractors : [],
    }
    try {
      const saved = editing ? await updateEquipment(equipment.id, payload) : await createEquipment(payload)
      toast.success(editing ? `${saved.code} updated` : `${saved.code} added to the fleet`)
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
      title={editing ? `Edit ${equipment.code}` : 'Add equipment'}
      description={editing ? 'Update this machine. Changing the status does not touch existing reservations.' : 'Add a machine to the fleet so it can be scheduled.'}
      footer={<>
        <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
        <Button type="submit" form="equipment-form" loading={saving}>{editing ? 'Save changes' : 'Add equipment'}</Button>
      </>}
    >
      <form id="equipment-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        {errors._form && <p role="alert" className="rounded border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger sm:col-span-2">{errors._form}</p>}
        <div className="flex items-center gap-4 rounded-md border border-stone-200 bg-stone-50 px-4 py-3 sm:col-span-2" aria-hidden
          style={form.status !== 'available' ? { backgroundImage: HATCH } : undefined}>
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-forest text-white"><CategoryIcon category={form.category} className="h-6 w-6" /></span>
          <div className="min-w-0 flex-1"><p className="font-kpi truncate text-lg leading-none">{form.code || 'New machine'}</p><p className="mt-1 truncate text-xs text-ink-muted">{form.name || EQUIPMENT_CATEGORIES[form.category]}{form.status !== 'available' ? ` - ${STATUS_OPTIONS.find((o) => o.value === form.status)?.label}` : ''}</p></div>
          {form.engine_hours !== '' && form.next_service_hours !== '' && <ServiceGauge size={56} equipment={{ engine_hours: Number(form.engine_hours), next_service_hours: Number(form.next_service_hours), hours_to_service: Number(form.next_service_hours) - Number(form.engine_hours) }} />}
        </div>
        <Field label="Code" error={errors.code} required><Input value={form.code} onChange={set('code')} placeholder="TR-05" autoComplete="off" autoFocus /></Field>
        <Field label="Category" error={errors.category} required>
          <Select value={form.category} onChange={set('category')} options={Object.entries(EQUIPMENT_CATEGORIES).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Name" error={errors.name} required className="sm:col-span-2"><Input value={form.name} onChange={set('name')} placeholder="Mahindra 575 DI" autoComplete="off" /></Field>
        <Field label="Brand / model" error={errors.brand_model}><Input value={form.brand_model} onChange={set('brand_model')} autoComplete="off" /></Field>
        <Field label="Status" error={errors.status}><Select value={form.status} onChange={set('status')} options={STATUS_OPTIONS} /></Field>
        <Field label="Engine hours" error={errors.engine_hours} hint="Leave empty if the machine has no hour meter">
          <Input type="number" min="0" step="0.1" inputMode="decimal" value={form.engine_hours} onChange={set('engine_hours')} />
        </Field>
        <Field label="Next service at (hours)" error={errors.next_service_hours} hint={form.engine_hours !== '' && form.next_service_hours !== '' && Number(form.next_service_hours) < Number(form.engine_hours) ? 'Lower than the engine hours: this machine will show as service overdue.' : 'Engine hour reading when service is due'}>
          <Input type="number" min="0" step="0.1" inputMode="decimal" value={form.next_service_hours} onChange={set('next_service_hours')} />
        </Field>

        {isAttachment && (
          <fieldset className="sm:col-span-2">
            <legend className="mb-1 text-xs font-semibold text-ink-soft">Compatible tractors</legend>
            <p className="mb-2 text-xs text-ink-muted">Tick every tractor that can pull this attachment. Nothing is assumed: with none ticked, this machine cannot be scheduled with any tractor.</p>
            <div className={cn('grid gap-2 sm:grid-cols-2', errors.compatible_tractors && 'rounded border border-danger p-2')}>
              {tractors.length === 0 && <p className="text-sm text-ink-muted">No tractors in the fleet yet.</p>}
              {tractors.map((t) => (
                <label key={t.id} className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded border border-stone-300 px-3 py-2 text-sm has-[:checked]:border-forest has-[:checked]:bg-forest-50">
                  <input type="checkbox" className="h-4 w-4 accent-forest" checked={form.compatible_tractors.includes(t.id)} onChange={() => toggleTractor(t.id)} />
                  <span className="min-w-0 truncate"><b className="font-semibold">{t.code}</b> <span className="text-ink-muted">{t.brand_model || t.name}</span></span>
                </label>
              ))}
            </div>
            {errors.compatible_tractors && <p role="alert" className="mt-1.5 text-xs font-medium text-danger">{errors.compatible_tractors}</p>}
          </fieldset>
        )}

        <Field label="Notes" error={errors.notes} className="sm:col-span-2"><Textarea value={form.notes} onChange={set('notes')} placeholder="Condition, spares awaited, quirks..." /></Field>
      </form>
    </Dialog>
  )
}
