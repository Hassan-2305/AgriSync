import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { UserCheck } from 'lucide-react'
import { Button, Dialog, Field, Input, Select, Textarea } from '../ui'
import { SOURCES } from './meta'
import { createRequest } from '../../services/crm'
import { listFarmers } from '../../services/farmers'
import { useDebounce } from '../../hooks/useDebounce'
import { errorMessage, fieldErrors } from '../../utils/errors'
import { cn } from '../../utils/cn'

const QTY_UNITS = ['acre', 'bigha', 'hectare', 'hour', 'day']
const EMPTY = { source: 'phone_call', phone: '', caller_name: '', village: '', service: '', required_date: '', quantity: '', quantity_unit: 'acre', crop: '', notes: '' }
const CAPTURE_SOURCES = ['phone_call', 'missed_call', 'whatsapp', 'walk_in', 'village_rep']

/** Fast capture form: phone first, Enter saves. "Save and add next" keeps the dialog open for back-to-back calls. */
export function RequestFormDialog({ open, onOpenChange, villages, services, onSaved }) {
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [match, setMatch] = useState(null)
  const phoneRef = useRef(null)
  const digits = form.phone.replace(/\D/g, '').slice(-10)
  const debounced = useDebounce(digits, 350)

  useEffect(() => { if (open) { setForm(EMPTY); setErrors({}); setMatch(null) } }, [open])

  useEffect(() => {
    let live = true
    if (!open || debounced.length < 10) { setMatch(null); return undefined }
    listFarmers({ search: debounced, page_size: 1 }).then((r) => { if (live) setMatch(r.results[0] || null) }).catch(() => {})
    return () => { live = false }
  }, [debounced, open])

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const missed = form.source === 'missed_call'

  const submit = async (another) => {
    setSaving(true); setErrors({})
    const body = { ...form, village: form.village || null, service: form.service || null, required_date: form.required_date || null, quantity: form.quantity || null }
    if (missed) { body.quantity = null; body.service = null }
    try {
      await createRequest(body)
      toast.success(missed ? 'Missed call logged' : 'Request logged')
      onSaved()
      if (another) { setForm({ ...EMPTY, source: form.source }); setMatch(null); phoneRef.current?.focus() } else onOpenChange(false)
    } catch (err) {
      const fe = fieldErrors(err)
      setErrors(fe)
      if (!Object.keys(fe).length || fe._form) toast.error(fe._form || errorMessage(err))
    } finally { setSaving(false) }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Log a request" description="Every call, missed call and message goes in here so nothing is lost." size="lg"
      footer={<>
        <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button variant="secondary" loading={saving} onClick={() => submit(true)}>Save and add next</Button>
        <Button type="submit" form="request-form" loading={saving}>Save</Button>
      </>}>
      <form id="request-form" onSubmit={(e) => { e.preventDefault(); submit(false) }} className="space-y-4">
        <div role="radiogroup" aria-label="How did it come in" className="flex flex-wrap gap-2">
          {CAPTURE_SOURCES.map((s) => {
            const Icon = SOURCES[s].icon
            return (
              <button key={s} type="button" role="radio" aria-checked={form.source === s} onClick={() => setForm((f) => ({ ...f, source: s }))}
                className={cn('inline-flex h-10 items-center gap-2 rounded-md border px-3 text-sm font-semibold transition-colors',
                  form.source === s ? 'border-forest bg-forest-50 text-forest-700' : 'border-stone-300 bg-white text-ink-soft hover:border-stone-400')}>
                <Icon className="h-4 w-4" aria-hidden />{SOURCES[s].label}
              </button>
            )
          })}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone" error={errors.phone} required={missed}>
            <Input ref={phoneRef} autoFocus inputMode="tel" autoComplete="off" placeholder="98270 12345" value={form.phone} onChange={set('phone')} />
          </Field>
          <Field label="Name" error={errors.caller_name}><Input value={form.caller_name} onChange={set('caller_name')} autoComplete="off" /></Field>
        </div>
        {match && (
          <p className="flex items-center gap-2 rounded-md border border-forest-200 bg-forest-50 px-3 py-2 text-sm text-forest-700">
            <UserCheck className="h-4 w-4 shrink-0" aria-hidden />Existing farmer: <strong>{match.name}</strong>, {match.village_name}. This request will be linked.
          </p>
        )}
        {errors._form && <p role="alert" className="text-sm font-medium text-danger">{errors._form}</p>}

        {!missed && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Village" error={errors.village}><Select value={form.village} onChange={set('village')} placeholder="Select village" options={(villages ?? []).map((v) => ({ value: v.id, label: v.name }))} /></Field>
              <Field label="Service wanted" error={errors.service}><Select value={form.service} onChange={set('service')} placeholder="Not sure yet" options={(services ?? []).map((s) => ({ value: s.id, label: s.name }))} /></Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Needed on" error={errors.required_date}><Input type="date" value={form.required_date} onChange={set('required_date')} /></Field>
              <Field label="Quantity" error={errors.quantity}><Input type="number" inputMode="decimal" min="0" step="0.5" value={form.quantity} onChange={set('quantity')} /></Field>
              <Field label="Unit (as said)"><Select value={form.quantity_unit} onChange={set('quantity_unit')} options={QTY_UNITS.map((u) => ({ value: u, label: u }))} /></Field>
            </div>
            <Field label="Crop"><Input value={form.crop} onChange={set('crop')} placeholder="soybean, wheat, gram..." /></Field>
          </>
        )}
        <Field label="Notes" error={errors.notes}><Textarea rows={2} value={form.notes} onChange={set('notes')} /></Field>
      </form>
    </Dialog>
  )
}
