import { useState } from 'react'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input, Select } from '../ui'
import { createPayPeriod, payPeriod } from '../../services/finance'
import { errorMessage } from '../../utils/errors'
import { todayISO } from '../../utils/format'

export function NewPeriodDialog({ open, onOpenChange, onCreated }) {
  const [form, setForm] = useState({ start: '', end: todayISO() })
  const [saving, setSaving] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    if (!form.start || !form.end) return toast.error('Choose both dates.')
    setSaving(true)
    try { const p = await createPayPeriod(form); toast.success('Pay period created'); onOpenChange(false); onCreated(p) }
    catch (err) { toast.error(errorMessage(err)) } finally { setSaving(false) }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="sm" title="New pay period" description="Wages cover jobs completed between these dates."
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="period-form" loading={saving}>Create</Button></>}>
      <form id="period-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label="From" required><Input type="date" value={form.start} onChange={(e) => setForm((f) => ({ ...f, start: e.target.value }))} /></Field>
        <Field label="To" required><Input type="date" value={form.end} onChange={(e) => setForm((f) => ({ ...f, end: e.target.value }))} /></Field>
      </form>
    </Dialog>
  )
}

/** Mark approved wages as paid (all operators, or one). Records how it was paid; money itself moves outside KrishiFlow. */
export function PayWagesDialog({ open, onOpenChange, period, operator, onPaid }) {
  const [form, setForm] = useState({ method: 'cash', reference: '' })
  const [saving, setSaving] = useState(false)
  const submit = async (e) => {
    e.preventDefault(); setSaving(true)
    try {
      const res = await payPeriod(period.id, { ...form, ...(operator ? { operator: operator.operator_id } : {}) })
      toast.success(`${res.paid_entries} wage entr${res.paid_entries === 1 ? 'y' : 'ies'} marked paid`); onOpenChange(false); onPaid()
    } catch (err) { toast.error(errorMessage(err)) } finally { setSaving(false) }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="sm" title={operator ? `Pay ${operator.operator}` : 'Pay all approved wages'}
      description="This records that the wages were paid; the payment itself happens outside KrishiFlow."
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="paywage-form" loading={saving}>Mark as paid</Button></>}>
      <form id="paywage-form" onSubmit={submit} className="space-y-4">
        <Field label="Method"><Select value={form.method} onChange={(e) => setForm((f) => ({ ...f, method: e.target.value }))} options={[{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI (recorded)' }]} /></Field>
        <Field label="Reference" hint="Optional - UTR or note"><Input value={form.reference} onChange={(e) => setForm((f) => ({ ...f, reference: e.target.value }))} /></Field>
      </form>
    </Dialog>
  )
}
