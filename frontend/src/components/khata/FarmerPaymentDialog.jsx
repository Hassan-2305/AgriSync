import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input, Select } from '../ui'
import { recordFarmerPayment } from '../../services/finance'
import { errorMessage, fieldErrors } from '../../utils/errors'
import { formatINR } from '../../utils/format'

/** One payment from the farmer, applied to their oldest open invoices first. */
export function FarmerPaymentDialog({ open, onOpenChange, farmer, owed, onSaved }) {
  const [form, setForm] = useState({ amount: '', method: 'cash', reference: '' })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const keyRef = useRef('')
  useEffect(() => { if (open) { setForm({ amount: '', method: 'cash', reference: '' }); setErrors({}); keyRef.current = crypto.randomUUID?.() ?? String(Date.now()) + Math.random() } }, [open, farmer?.id])
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const submit = async (e) => {
    e.preventDefault()
    const amount = Number(form.amount)
    if (!(amount > 0)) return setErrors({ amount: 'Enter an amount greater than zero.' })
    if (amount > owed) return setErrors({ amount: `More than the ${formatINR(owed)} owed on invoices.` })
    setSaving(true); setErrors({})
    try {
      const res = await recordFarmerPayment(farmer.id, { amount: amount.toFixed(2), method: form.method, reference: form.reference.trim(), idempotency_key: keyRef.current })
      toast.success(`${formatINR(amount)} recorded across ${res.applied.length} invoice${res.applied.length === 1 ? '' : 's'}`)
      onOpenChange(false); onSaved()
    } catch (err) {
      const fe = fieldErrors(err); setErrors(fe)
      if (!Object.keys(fe).length) toast.error(errorMessage(err))
    } finally { setSaving(false) }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="sm" title="Record payment" description={farmer && `${farmer.name} - applied to oldest invoices first`}
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button><Button type="submit" form="khata-pay" loading={saving}>Record payment</Button></>}>
      <form id="khata-pay" onSubmit={submit} className="space-y-4" noValidate>
        <div className="flex items-baseline justify-between rounded border border-warning-border bg-warning-soft px-3 py-2.5"><span className="micro-label">Owed on invoices</span><span className="font-kpi text-xl text-danger">{formatINR(owed)}</span></div>
        <Field label="Amount (INR)" error={errors.amount} required><Input type="number" min="0" step="0.01" inputMode="decimal" value={form.amount} onChange={set('amount')} autoFocus /></Field>
        <Field label="Method"><Select value={form.method} onChange={set('method')} options={[{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI (recorded by staff)' }]} /></Field>
        <Field label={form.method === 'upi' ? 'UPI transaction ID (UTR)' : 'Receipt reference'} hint={form.method === 'upi' ? 'KrishiFlow only records this - it does not process or verify UPI payments.' : 'Optional'}><Input value={form.reference} onChange={set('reference')} autoComplete="off" /></Field>
      </form>
    </Dialog>
  )
}
