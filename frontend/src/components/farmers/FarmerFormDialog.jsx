import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input, Select, Textarea } from '../ui'
import { createFarmer, updateFarmer } from '../../services/farmers'
import { errorMessage, fieldErrors } from '../../utils/errors'
import { formatNumber } from '../../utils/format'

const EMPTY = { name: '', phone: '', village: '', address: '', land_area: '', land_unit: '', notes: '' }

const toForm = (farmer, landUnits) => farmer
  ? { name: farmer.name, phone: farmer.phone, village: String(farmer.village ?? ''), address: farmer.address ?? '', land_area: String(farmer.land_area ?? ''), land_unit: String(farmer.land_unit ?? ''), notes: farmer.notes ?? '' }
  : { ...EMPTY, land_unit: String(landUnits[0]?.id ?? '') }

/** Create (farmer = null) or edit a farmer. Validation errors from the API appear under each field. */
export function FarmerFormDialog({ open, onOpenChange, farmer, villages, landUnits, onSaved }) {
  const [form, setForm] = useState(() => toForm(farmer, landUnits))
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const editing = !!farmer

  // Reset the form each time the dialog opens
  useEffect(() => {
    if (open) { setForm(toForm(farmer, landUnits)); setErrors({}) }
  }, [open, farmer, landUnits])

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const unit = landUnits.find((u) => String(u.id) === form.land_unit)
  const acres = unit && form.land_area !== '' ? Number(form.land_area) * unit.acres_per_unit : null

  const submit = async (e) => {
    e.preventDefault()
    setSaving(true)
    setErrors({})
    const payload = { ...form, village: Number(form.village) || null, land_unit: Number(form.land_unit) || null, land_area: form.land_area === '' ? null : form.land_area }
    try {
      const saved = editing ? await updateFarmer(farmer.id, payload) : await createFarmer(payload)
      toast.success(editing ? 'Farmer updated' : `${saved.name} added`)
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
      title={editing ? 'Edit farmer' : 'Add farmer'}
      description={editing ? `Update the details for ${farmer.name}.` : 'Register a farmer so bookings can be taken in their name.'}
      footer={<>
        <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
        <Button type="submit" form="farmer-form" loading={saving}>{editing ? 'Save changes' : 'Add farmer'}</Button>
      </>}
    >
      <form id="farmer-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        {errors._form && <p role="alert" className="rounded border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger sm:col-span-2">{errors._form}</p>}
        <Field label="Full name" error={errors.name} required><Input value={form.name} onChange={set('name')} autoComplete="off" autoFocus /></Field>
        <Field label="Phone" error={errors.phone} required hint="10-digit mobile number"><Input value={form.phone} onChange={set('phone')} inputMode="tel" autoComplete="off" /></Field>
        <Field label="Village" error={errors.village} required className="sm:col-span-2">
          <Select value={form.village} onChange={set('village')} placeholder="Select village" options={villages.map((v) => ({ value: v.id, label: `${v.name} (${v.distance_km} km)` }))} />
        </Field>
        <Field label="Land area" error={errors.land_area} hint={acres !== null ? `= ${formatNumber(acres)} acres` : 'How much land the farmer owns'}>
          <Input type="number" min="0" step="0.01" inputMode="decimal" value={form.land_area} onChange={set('land_area')} />
        </Field>
        <Field label="Land unit" error={errors.land_unit} hint={unit ? `1 ${unit.code} = ${formatNumber(unit.acres_per_unit)} acres` : undefined}>
          <Select value={form.land_unit} onChange={set('land_unit')} options={landUnits.map((u) => ({ value: u.id, label: u.name }))} />
        </Field>
        <Field label="Address" error={errors.address} className="sm:col-span-2"><Input value={form.address} onChange={set('address')} /></Field>
        <Field label="Notes" error={errors.notes} className="sm:col-span-2"><Textarea value={form.notes} onChange={set('notes')} placeholder="Crops, access to the field, preferences..." /></Field>
      </form>
    </Dialog>
  )
}
