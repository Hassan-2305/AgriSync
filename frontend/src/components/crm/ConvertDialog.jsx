import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { CheckCircle2, MessageCircle } from 'lucide-react'
import { Button, Dialog, Field, Input, Select } from '../ui'
import { convertRequest, listFields } from '../../services/crm'
import { errorMessage, fieldErrors } from '../../utils/errors'
import { formatDate, formatINR } from '../../utils/format'

/** Convert a request into booking(s). Everything already on the request is reused; override only what changed. */
export function ConvertDialog({ request, services, open, onOpenChange, onConverted, onMessage }) {
  const [form, setForm] = useState({ service: '', quantity: '', requested_date: '', field: '' })
  const [fields, setFields] = useState([])
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState(null)

  useEffect(() => {
    if (!open || !request) return
    setResult(null); setErrors({})
    setForm({ service: request.service || '', quantity: '', requested_date: request.required_date || '', field: request.field || '' })
    if (request.farmer) listFields({ farmer: request.farmer, page_size: 50 }).then((r) => setFields(r.results)).catch(() => setFields([]))
    else setFields([])
  }, [open, request])

  if (!request) return null
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const isGroup = !!request.group
  const spoken = request.quantity ? `${request.quantity} ${request.quantity_unit || ''}`.trim() : null

  const submit = async (e) => {
    e.preventDefault()
    setSaving(true); setErrors({})
    const body = {}
    if (form.service) body.service = form.service
    if (form.quantity) body.quantity = form.quantity
    if (form.requested_date) body.requested_date = form.requested_date
    if (form.field) body.field = form.field
    try {
      const res = await convertRequest(request.id, body)
      setResult(res.bookings)
      toast.success(res.bookings.length > 1 ? `${res.bookings.length} bookings created` : `Booking ${res.bookings[0].reference} created`)
      onConverted()
    } catch (err) {
      const fe = fieldErrors(err)
      setErrors(fe)
      if (!Object.keys(fe).length || fe._form) toast.error(fe._form || errorMessage(err))
    } finally { setSaving(false) }
  }

  if (result) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange} title="Converted to booking" footer={<Button onClick={() => onOpenChange(false)}>Done</Button>}>
        <ul className="space-y-3">
          {result.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-3 rounded-md border border-success-border bg-success-soft px-3 py-2.5">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-sm font-semibold"><CheckCircle2 className="h-4 w-4 text-success" aria-hidden /><span className="num">{b.reference}</span> - {b.farmer_name}</p>
                <p className="num text-xs text-ink-muted">{b.service_name} - {formatDate(b.requested_date)} - {formatINR(b.estimated_amount)} @ {formatINR(b.agreed_rate)}</p>
              </div>
              <Button size="sm" variant="secondary" icon={<MessageCircle className="h-4 w-4" />} onClick={() => onMessage(b.id)}>Message</Button>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-ink-muted">Bookings start as pending. Schedule them from Bookings or Dispatch.</p>
      </Dialog>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Convert to booking" description={`Request #${request.id} - ${request.caller_name || request.phone || 'unknown caller'}`}
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="convert-form" loading={saving}>Create booking{isGroup ? 's' : ''}</Button></>}>
      <form id="convert-form" onSubmit={submit} className="space-y-4">
        {!request.farmer && !isGroup && (
          <p className="rounded-md border border-info-border bg-info-soft px-3 py-2 text-sm text-info">
            No registered farmer matches this caller. A farmer will be created from the name, phone and village on this request.
          </p>
        )}
        {isGroup && <p className="rounded-md border border-forest-200 bg-forest-50 px-3 py-2 text-sm text-forest-700">One booking per member ({request.group_items.length}) using the group's agreed rate when one is valid.</p>}
        <Field label="Service" error={errors.service} required><Select value={form.service} onChange={set('service')} placeholder="Choose service" options={(services ?? []).map((s) => ({ value: s.id, label: s.name }))} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date needed" error={errors.requested_date} required><Input type="date" value={form.requested_date} onChange={set('requested_date')} /></Field>
          {!isGroup && <Field label="Quantity" error={errors.quantity} hint={spoken ? `Caller said ${spoken}. Leave blank to convert it automatically.` : 'Hours, acres or days as the service bills'}>
            <Input type="number" inputMode="decimal" step="0.5" min="0" value={form.quantity} onChange={set('quantity')} placeholder={spoken || ''} /></Field>}
        </div>
        {fields.length > 0 && !isGroup && <Field label="Field"><Select value={form.field} onChange={set('field')} placeholder="No field" options={fields.map((f) => ({ value: f.id, label: `${f.name} - ${f.declared_acres} acres` }))} /></Field>}
        {errors._form && <p role="alert" className="text-sm font-medium text-danger">{errors._form}</p>}
      </form>
    </Dialog>
  )
}
