import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { AlertCircle, CheckCircle2, Sprout } from 'lucide-react'
import { Button, Dialog, Field, Input, Select, Skeleton, Textarea } from '../ui'
import { FarmerPicker } from './FarmerPicker'
import { createBooking, estimateBooking, updateBooking } from '../../services/bookings'
import { getFarmer } from '../../services/farmers'
import { useAsync } from '../../hooks/useAsync'
import { useDebounce } from '../../hooks/useDebounce'
import { errorMessage, fieldErrors } from '../../utils/errors'
import { formatINR, formatNumber, todayISO } from '../../utils/format'
import { unitLabel } from './bookingUtils'

const EMPTY = { service: '', quantity: '', requested_date: '', preferred_time: '', needed_by: '', notes: '' }

const toForm = (b) => b
  ? { service: String(b.service), quantity: String(Number(b.quantity)), requested_date: b.requested_date, preferred_time: (b.preferred_time ?? '').slice(0, 5), needed_by: b.needed_by ?? '', notes: b.notes ?? '' }
  : { ...EMPTY, requested_date: todayISO() }

/** Live "rate x quantity" preview from GET bookings/estimate/. Shows the API's message if the job is not allowed. */
function EstimatePanel({ service, quantity }) {
  const debouncedQty = useDebounce(quantity, 400)
  const ready = !!service && Number(debouncedQty) > 0
  const { data, loading, error } = useAsync(() => estimateBooking(service.id, debouncedQty), [service?.id, debouncedQty], { enabled: ready })

  return (
    <div className="rounded border border-forest-200 bg-forest-50 p-4" aria-live="polite">
      <p className="micro-label">Live estimate</p>
      {!ready ? (
        <p className="mt-2 text-sm text-ink-muted">Choose a service and a quantity to see the price, duration and the machines needed.</p>
      ) : loading ? (
        <div className="mt-2 space-y-2"><Skeleton className="h-8 w-40" /><Skeleton className="h-4 w-56" /></div>
      ) : error ? (
        <p role="alert" className="mt-2 flex items-start gap-2 text-sm font-medium text-danger"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{error}</p>
      ) : data && (
        <>
          <p className="font-kpi mt-1 text-3xl text-forest-700">{formatINR(data.estimated_amount)}</p>
          <p className="num mt-1 text-sm text-ink-soft">{formatINR(data.rate)} x {formatNumber(data.quantity)} {unitLabel(data.billing_unit)}</p>
          <p className="mt-3 text-sm text-ink-soft">
            Estimated duration <b className="num text-ink">{formatNumber(data.estimated_duration_hours)} hours</b>
            {data.billing_unit === 'day' && <span className="text-ink-muted"> (held for whole days)</span>}
          </p>
          <p className="micro-label mt-3">Resources required</p>
          <ul className="mt-1.5 space-y-1">
            {data.requirements.length === 0 && <li className="text-sm text-ink-muted">No machines needed</li>}
            {data.requirements.map((r) => <li key={r} className="flex items-center gap-2 text-sm"><CheckCircle2 className="h-4 w-4 shrink-0 text-leaf-500" aria-hidden />{r}</li>)}
          </ul>
        </>
      )}
    </div>
  )
}

/** Create a booking, or edit a pending one (pass `booking`). API validation errors land under each field. */
export function BookingFormDialog({ open, onOpenChange, booking, services, onSaved }) {
  const editing = !!booking
  const [form, setForm] = useState(() => toForm(booking))
  const [farmer, setFarmer] = useState(null)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  // Reset every time the dialog opens; when editing, load the farmer for the picker card.
  useEffect(() => {
    if (!open) return
    setForm(toForm(booking)); setErrors({}); setFarmer(null)
    if (booking) getFarmer(booking.farmer).then(setFarmer).catch(() => {})
  }, [open, booking])

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const service = services.find((s) => String(s.id) === form.service)
  const unit = service?.billing_unit
  const availableServices = services.filter((s) => s.is_active || (booking && s.id === booking.service))

  const submit = async (e) => {
    e.preventDefault()
    const problems = {}
    if (!farmer) problems.farmer = 'Choose a farmer.'
    if (!form.service) problems.service = 'Choose a service.'
    if (!form.quantity || Number(form.quantity) <= 0) problems.quantity = 'Enter a quantity greater than zero.'
    if (!form.requested_date) problems.requested_date = 'Choose the date the farmer wants the job.'
    if (Object.keys(problems).length) { setErrors(problems); return }

    setSaving(true); setErrors({})
    const payload = {
      farmer: farmer.id, service: Number(form.service), quantity: form.quantity, requested_date: form.requested_date,
      preferred_time: form.preferred_time || null, needed_by: form.needed_by || null, notes: form.notes,
    }
    try {
      const saved = editing ? await updateBooking(booking.id, payload) : await createBooking(payload)
      toast.success(editing ? `${saved.reference} updated` : `Booking ${saved.reference} created`)
      onOpenChange(false); onSaved(saved)
    } catch (err) {
      const fe = fieldErrors(err)
      setErrors(Object.keys(fe).length ? fe : { _form: errorMessage(err) })
    } finally { setSaving(false) }
  }

  const landHint = farmer && unit === 'acre' ? `${farmer.name} owns ${formatNumber(farmer.area_acres)} acres` : undefined

  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="xl"
      title={editing ? `Edit ${booking.reference}` : 'New booking'}
      description={editing ? 'Only pending bookings can be edited.' : 'Record a farmer\'s request. It stays pending until it is scheduled.'}
      footer={<>
        <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
        <Button type="submit" form="booking-form" loading={saving}>{editing ? 'Save changes' : 'Create booking'}</Button>
      </>}>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <form id="booking-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
          {errors._form && <p role="alert" className="rounded border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger sm:col-span-2">{errors._form}</p>}
          <Field label="Farmer" error={errors.farmer} required className="sm:col-span-2"><FarmerPicker value={farmer} onChange={setFarmer} /></Field>
          <Field label="Service" error={errors.service} required className="sm:col-span-2">
            <Select value={form.service} onChange={set('service')} placeholder="Select a service"
              options={availableServices.map((s) => ({ value: s.id, label: `${s.name} - ${formatINR(s.unit_price)} ${s.billing_unit_label.toLowerCase()}` }))} />
          </Field>
          <Field label={unit ? `Quantity (${unitLabel(unit)})` : 'Quantity'} error={errors.quantity} required hint={landHint}>
            <Input type="number" min="0.01" step="0.01" inputMode="decimal" value={form.quantity} onChange={set('quantity')} placeholder={unit ? `Number of ${unitLabel(unit)}` : ''} />
          </Field>
          {unit === 'acre' && farmer && Number(farmer.area_acres) > 0 && (
            <div className="flex items-start pt-[1.625rem]">
              <Button variant="secondary" icon={<Sprout className="h-4 w-4" />} className="w-full" onClick={() => setForm((f) => ({ ...f, quantity: String(Number(farmer.area_acres)) }))}>Use farmer's land area</Button>
            </div>
          )}
          <Field label="Requested date" error={errors.requested_date} required><Input type="date" min={todayISO()} value={form.requested_date} onChange={set('requested_date')} /></Field>
          <Field label="Preferred time" error={errors.preferred_time} hint="Optional. The job will not start earlier."><Input type="time" value={form.preferred_time} onChange={set('preferred_time')} /></Field>
          <Field label="Needed by" error={errors.needed_by} hint="Optional hard deadline"><Input type="date" min={form.requested_date || todayISO()} value={form.needed_by} onChange={set('needed_by')} /></Field>
          <Field label="Notes" error={errors.notes} className="sm:col-span-2"><Textarea value={form.notes} onChange={set('notes')} placeholder="Field location, crop, access instructions..." /></Field>
        </form>
        <aside className="lg:sticky lg:top-0 lg:self-start"><EstimatePanel service={service} quantity={form.quantity} /></aside>
      </div>
    </Dialog>
  )
}
