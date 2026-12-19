import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input, Select } from '../ui'
import { addCreditNote, addInvoiceLine } from '../../services/finance'
import { errorMessage, fieldErrors } from '../../utils/errors'
import { formatINR } from '../../utils/format'

const KINDS = [
  { value: 'charge', label: 'Additional charge (adds to the bill)' },
  { value: 'discount', label: 'Discount (reduces the bill)' },
  { value: 'credit_note', label: 'Credit note (authorised correction)' },
]

/** Authorised adjustments are NEW rows with a reason and your name; the original invoice amounts are never edited. */
export function AdjustmentDialog({ open, onOpenChange, invoice, onSaved }) {
  const [form, setForm] = useState({ kind: 'charge', description: '', amount: '', reason: '' })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (open) { setForm({ kind: 'charge', description: '', amount: '', reason: '' }); setErrors({}) } }, [open, invoice?.id])
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const submit = async (e) => {
    e.preventDefault()
    const e2 = {}
    if (!(Number(form.amount) > 0)) e2.amount = 'Enter an amount greater than zero.'
    if (!form.reason.trim()) e2.reason = 'A reason is required.'
    if (form.kind !== 'credit_note' && !form.description.trim()) e2.description = 'Describe the line.'
    if (Object.keys(e2).length) return setErrors(e2)
    setSaving(true); setErrors({})
    try {
      const amount = Number(form.amount).toFixed(2)
      if (form.kind === 'credit_note') await addCreditNote(invoice.id, { amount, reason: form.reason.trim() })
      else await addInvoiceLine(invoice.id, { kind: form.kind, description: form.description.trim(), amount, reason: form.reason.trim() })
      toast.success('Adjustment recorded')
      onOpenChange(false); onSaved()
    } catch (err) {
      const fe = fieldErrors(err); setErrors(fe)
      if (!Object.keys(fe).length || fe._form) toast.error(fe._form || errorMessage(err))
    } finally { setSaving(false) }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="sm" title="Adjust invoice" description={invoice && `${invoice.reference} - balance ${formatINR(invoice.outstanding)}`}
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button><Button type="submit" form="adjust-form" loading={saving}>Record adjustment</Button></>}>
      <form id="adjust-form" onSubmit={submit} className="space-y-4" noValidate>
        <p className="rounded border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-ink-muted">History is kept: this adds a signed entry, it does not rewrite the original bill.</p>
        <Field label="Type"><Select value={form.kind} onChange={set('kind')} options={KINDS} /></Field>
        {form.kind !== 'credit_note' && <Field label="Line description" error={errors.description} required><Input value={form.description} onChange={set('description')} placeholder="e.g. Extra labour to pull tractor out" /></Field>}
        <Field label="Amount (INR)" error={errors.amount} required><Input type="number" min="0" step="0.01" inputMode="decimal" value={form.amount} onChange={set('amount')} /></Field>
        <Field label="Reason (shown on the record)" error={errors.reason} required><Input value={form.reason} onChange={set('reason')} maxLength={300} /></Field>
      </form>
    </Dialog>
  )
}
