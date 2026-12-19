import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input } from '../ui'
import { setPaymentTerms } from '../../services/finance'
import { errorMessage } from '../../utils/errors'

/** Due date, or "will pay after harvest" with the date the farmer promised. */
export function TermsDialog({ open, onOpenChange, invoice, onSaved }) {
  const [deferred, setDeferred] = useState(false)
  const [due, setDue] = useState('')
  const [expected, setExpected] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (open && invoice) { setDeferred(!!invoice.deferred_until_harvest); setDue(invoice.due_date || ''); setExpected(invoice.expected_payment_date || '') }
  }, [open, invoice])

  const submit = async (e) => {
    e.preventDefault(); setSaving(true)
    try {
      await setPaymentTerms(invoice.id, { deferred_until_harvest: deferred, expected_payment_date: deferred && expected ? expected : null, ...(due && !deferred ? { due_date: due } : {}) })
      toast.success('Payment terms saved'); onOpenChange(false); onSaved()
    } catch (err) { toast.error(errorMessage(err)) } finally { setSaving(false) }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="sm" title="Payment terms" description={invoice?.reference}
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="terms-form" loading={saving}>Save</Button></>}>
      <form id="terms-form" onSubmit={submit} className="space-y-4">
        <label className="flex items-start gap-3 rounded border border-stone-200 p-3 text-sm">
          <input type="checkbox" className="mt-1 h-4 w-4 accent-[#173D2D]" checked={deferred} onChange={(e) => setDeferred(e.target.checked)} />
          <span><b>Farmer will pay after harvest / sale of crop</b><br /><span className="text-xs text-ink-muted">Reminders wait until the promised date. Leave the date empty to use the default deferral period from finance settings.</span></span>
        </label>
        {deferred
          ? <Field label="Promised payment date" hint="Optional"><Input type="date" value={expected} onChange={(e) => setExpected(e.target.value)} /></Field>
          : <Field label="Due date"><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>}
      </form>
    </Dialog>
  )
}
