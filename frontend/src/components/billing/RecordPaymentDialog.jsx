import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input, Select } from '../ui'
import { recordPayment } from '../../services/invoices'
import { PAYMENT_METHODS } from '../../utils/constants'
import { errorCode, errorMessage, fieldErrors } from '../../utils/errors'
import { formatINR } from '../../utils/format'

/** Record a (possibly partial) payment. Checks the amount here first; the backend check (overpayment) is shown too. */
export function RecordPaymentDialog({ open, onOpenChange, invoice, onSaved }) {
  const [form, setForm] = useState({ amount: '', method: 'cash', reference: '' })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const outstanding = invoice?.outstanding ?? 0
  // One key per opened dialog: a double-click or retry can never record the same payment twice.
  const keyRef = useRef('')

  useEffect(() => {
    if (open) { setForm({ amount: '', method: 'cash', reference: '' }); setErrors({}); keyRef.current = crypto.randomUUID?.() ?? String(Date.now()) + Math.random() }
  }, [open, invoice?.id])

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  const submit = async (e) => {
    e.preventDefault()
    const amount = Number(form.amount)
    if (!form.amount || !(amount > 0)) return setErrors({ amount: 'Enter an amount greater than zero.' })
    if (amount > outstanding) return setErrors({ amount: `Cannot be more than the outstanding balance of ${formatINR(outstanding)}.` })
    setSaving(true)
    setErrors({})
    try {
      const updated = await recordPayment(invoice.id, { amount: amount.toFixed(2), method: form.method, reference: form.reference.trim(), idempotency_key: keyRef.current })
      toast.success(`${formatINR(amount)} recorded on ${invoice.reference}`)
      onOpenChange(false)
      onSaved(updated)
    } catch (err) {
      if (errorCode(err) === 'overpayment') setErrors({ amount: errorMessage(err) })
      else {
        const fe = fieldErrors(err)
        setErrors(fe)
        if (!Object.keys(fe).length) toast.error(errorMessage(err))
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      open={open} onOpenChange={onOpenChange} size="sm" title="Record payment"
      description={invoice && `${invoice.reference} - ${invoice.farmer_name}`}
      footer={<>
        <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
        <Button type="submit" form="payment-form" loading={saving}>Record payment</Button>
      </>}
    >
      <form id="payment-form" onSubmit={submit} className="space-y-4" noValidate>
        {errors._form && <p role="alert" className="rounded border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger">{errors._form}</p>}
        <div className="flex items-baseline justify-between rounded border border-warning-border bg-warning-soft px-3 py-2.5">
          <span className="micro-label">Outstanding</span>
          <span className="font-kpi text-xl text-danger">{formatINR(outstanding)}</span>
        </div>
        <Field label="Amount (INR)" error={errors.amount} required>
          <Input type="number" min="0" step="0.01" inputMode="decimal" value={form.amount} onChange={set('amount')} autoFocus />
        </Field>
        <div className="-mt-2 flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="secondary" onClick={() => setForm((f) => ({ ...f, amount: String(outstanding) }))}>Full balance</Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => setForm((f) => ({ ...f, amount: String(Math.round(outstanding / 2)) }))}>Half</Button>
        </div>
        <Field label="Method" error={errors.method} required>
          <Select value={form.method} onChange={set('method')} options={Object.entries(PAYMENT_METHODS).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label={form.method === 'upi' ? 'UPI transaction ID (UTR)' : 'Receipt reference'} error={errors.reference} hint={form.method === 'upi' ? 'Recorded as you type it - KrishiFlow does not process or verify UPI payments.' : 'Optional'}>
          <Input value={form.reference} onChange={set('reference')} autoComplete="off" />
        </Field>
      </form>
    </Dialog>
  )
}
