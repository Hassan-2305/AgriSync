import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input, Textarea } from '../ui'
import { completeBooking } from '../../services/bookings'
import { errorMessage, fieldErrors } from '../../utils/errors'
import { formatINR } from '../../utils/format'
import { fromIstInput, toIstInput, unitLabel } from './bookingUtils'

const BLANK = { actual_quantity: '', actual_start: '', actual_end: '', meter_start: '', meter_end: '', completion_notes: '' }

const initialForm = (b) => ({
  actual_quantity: String(Number(b.quantity)),
  actual_start: toIstInput(b.started_at || b.scheduled_start),
  actual_end: toIstInput(b.scheduled_end || new Date().toISOString()),
  meter_start: b.meter_start ?? '',
  meter_end: '',
  completion_notes: '',
})

/** Finish a job: confirm the billable quantity, which becomes the invoice. */
export function CompleteJobDialog({ booking, onClose, onDone }) {
  const navigate = useNavigate()
  const [form, setForm] = useState(BLANK)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  useEffect(() => { if (booking) { setForm(initialForm(booking)); setErrors({}) } }, [booking])
  if (!booking) return <Dialog open={false} onOpenChange={onClose} title="Complete job" />

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const qty = Number(form.actual_quantity)
  const bill = qty > 0 ? qty * Number(booking.agreed_rate) : null

  const submit = async (e) => {
    e.preventDefault()
    setSaving(true); setErrors({})
    const payload = {
      actual_quantity: form.actual_quantity,
      actual_start: fromIstInput(form.actual_start),
      actual_end: fromIstInput(form.actual_end),
      meter_start: form.meter_start === '' ? null : form.meter_start,
      meter_end: form.meter_end === '' ? null : form.meter_end,
      completion_notes: form.completion_notes,
    }
    try {
      const done = await completeBooking(booking.id, payload)
      const invoice = done.invoice
      toast.success(invoice ? `Job completed. Invoice ${invoice.reference} created for ${formatINR(invoice.total_amount)}.` : 'Job completed', {
        action: invoice ? { label: 'View in Billing', onClick: () => navigate(`/billing?search=${invoice.reference}`) } : undefined,
        duration: 8000,
      })
      onClose(); onDone(done)
    } catch (err) {
      const fe = fieldErrors(err)
      setErrors(Object.keys(fe).length ? fe : { _form: errorMessage(err) })
    } finally { setSaving(false) }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" title="Complete job"
      description={`${booking.reference} - ${booking.farmer_name} - ${booking.service_name}`}
      footer={<>
        <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button type="submit" form="complete-job-form" loading={saving}>Complete and create invoice</Button>
      </>}>
      <form id="complete-job-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        {errors._form && <p role="alert" className="rounded border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger sm:col-span-2">{errors._form}</p>}
        <Field label={`Actual billable quantity (${unitLabel(booking.billing_unit)})`} error={errors.actual_quantity} required hint={`Booked: ${Number(booking.quantity)} ${unitLabel(booking.billing_unit)}`}>
          <Input type="number" min="0.01" step="0.01" inputMode="decimal" value={form.actual_quantity} onChange={set('actual_quantity')} autoFocus />
        </Field>
        <div className="rounded-lg border border-stone-300 border-t-4 border-t-forest bg-white px-4 py-3 shadow-sm">
          <p className="micro-label">Final bill</p>
          <p className="font-kpi mt-1 text-2xl text-forest-700">{bill !== null ? formatINR(bill) : '-'}</p>
          <p className="num mt-0.5 text-xs text-ink-muted">{qty > 0 ? `${qty} x ${formatINR(booking.agreed_rate)} agreed rate` : 'Enter a quantity'}</p>
        </div>
        <Field label="Actual start" error={errors.actual_start}><Input type="datetime-local" value={form.actual_start} onChange={set('actual_start')} /></Field>
        <Field label="Actual end" error={errors.actual_end}><Input type="datetime-local" value={form.actual_end} onChange={set('actual_end')} /></Field>
        <Field label="Meter at start (hours)" error={errors.meter_start} hint="Optional, tractors and combines">
          <Input type="number" min="0" step="0.1" inputMode="decimal" value={form.meter_start} onChange={set('meter_start')} />
        </Field>
        <Field label="Meter at end (hours)" error={errors.meter_end} hint="Adds to the machine's engine hours">
          <Input type="number" min="0" step="0.1" inputMode="decimal" value={form.meter_end} onChange={set('meter_end')} />
        </Field>
        <Field label="Completion notes" error={errors.completion_notes} className="sm:col-span-2">
          <Textarea value={form.completion_notes} onChange={set('completion_notes')} placeholder="Anything worth recording about the job" />
        </Field>
      </form>
    </Dialog>
  )
}
