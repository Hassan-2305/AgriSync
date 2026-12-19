import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Calculator } from 'lucide-react'
import { Button, Dialog, Field, Input, Select, Textarea } from '../ui'
import { useAsync } from '../../hooks/useAsync'
import { useDebounce } from '../../hooks/useDebounce'
import { createField, previewConversion, updateField } from '../../services/crm'
import { errorMessage, fieldErrors } from '../../utils/errors'

const CROPS = ['soybean', 'wheat', 'gram', 'maize', 'cotton', 'sugarcane', 'onion', 'garlic']

/** Add or edit a field. The acres figure is previewed from the live conversion factor (district override aware). */
export function FieldFormDialog({ open, onOpenChange, farmer, field, landUnits, onSaved }) {
  const [form, setForm] = useState({ name: '', crop: '', original_area: '', original_unit: '', notes: '' })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setErrors({})
    setForm(field
      ? { name: field.name, crop: field.crop, original_area: String(field.original_area), original_unit: String(field.original_unit), notes: field.notes }
      : { name: '', crop: '', original_area: '', original_unit: String(landUnits?.find((u) => u.code === farmer?.land_unit_code)?.id ?? landUnits?.[0]?.id ?? ''), notes: '' })
  }, [open, field, farmer, landUnits])

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const area = useDebounce(form.original_area, 300)
  const ready = open && Number(area) > 0 && !!form.original_unit
  const { data: preview } = useAsync(() => previewConversion({ area, unit: form.original_unit, village: field?.village ?? farmer?.village }), [area, form.original_unit], { enabled: ready })

  const submit = async (e) => {
    e.preventDefault(); setSaving(true); setErrors({})
    try {
      if (field) await updateField(field.id, form)
      else await createField({ ...form, farmer: farmer.id })
      toast.success(field ? 'Field updated' : 'Field added')
      onOpenChange(false); onSaved()
    } catch (err) {
      const fe = fieldErrors(err); setErrors(fe)
      if (!Object.keys(fe).length || fe._form) toast.error(fe._form || errorMessage(err))
    } finally { setSaving(false) }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={field ? 'Edit field' : 'Add field'} description={farmer ? `For ${farmer.name}, ${farmer.village_name}` : undefined}
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="field-form" loading={saving}>Save field</Button></>}>
      <form id="field-form" onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Field name" error={errors.name} required><Input value={form.name} onChange={set('name')} placeholder="North plot" autoFocus /></Field>
          <Field label="Crop" error={errors.crop}><Input list="crop-options" value={form.crop} onChange={set('crop')} placeholder="soybean" /><datalist id="crop-options">{CROPS.map((c) => <option key={c} value={c} />)}</datalist></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Area" error={errors.original_area} required><Input type="number" inputMode="decimal" min="0" step="0.01" value={form.original_area} onChange={set('original_area')} /></Field>
          <Field label="Unit" error={errors.original_unit} required><Select value={form.original_unit} onChange={set('original_unit')} options={(landUnits ?? []).map((u) => ({ value: u.id, label: u.name }))} /></Field>
        </div>
        {preview && ready && (
          <p className="flex items-start gap-2 rounded-md border border-forest-200 bg-forest-50 px-3 py-2 text-sm text-forest-700" aria-live="polite">
            <Calculator className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span><strong className="num">{preview.acres} acres</strong> ({preview.factor} acre per {preview.unit}, {preview.source}). This factor is saved with the field and will not change later.</span>
          </p>
        )}
        <Field label="Notes"><Textarea rows={2} value={form.notes} onChange={set('notes')} /></Field>
        {errors._form && <p role="alert" className="text-sm text-danger">{errors._form}</p>}
      </form>
    </Dialog>
  )
}
