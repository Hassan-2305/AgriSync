import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input } from '../ui'
import { payBalance } from '../../services/tools'
import { errorMessage, fieldErrors } from '../../utils/errors'
import { formatINR } from '../../utils/format'
import { cn } from '../../utils/cn'

export function PayBalanceDialog({ open, onOpenChange, rental, onDone }) {
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('cash')
  const [reference, setReference] = useState('')
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (open && rental) { setAmount(String(rental.balance_due)); setMethod('cash'); setReference(''); setErrors({}) } }, [open, rental])
  if (!rental) return null
  const submit = async (e) => {
    e.preventDefault(); setSaving(true); setErrors({})
    try { await payBalance(rental.id, { amount, method, reference }); toast.success('Payment recorded'); onOpenChange(false); onDone() }
    catch (err) { const fe = fieldErrors(err); setErrors(fe); if (!Object.keys(fe).length) toast.error(errorMessage(err)) }
    finally { setSaving(false) }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="sm" title="Record balance payment" description={`${rental.farmer_name} owes ${formatINR(rental.balance_due)} for ${rental.tool_code}.`}
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="pay-form" loading={saving}>Record payment</Button></>}>
      <form id="pay-form" onSubmit={submit} className="space-y-4">
        <Field label="Amount (Rs)" error={errors.amount} required><Input type="number" min="1" max={rental.balance_due} step="1" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <div className="flex gap-1.5" role="radiogroup" aria-label="Paid by">
          {['cash', 'upi'].map((m) => (
            <button key={m} type="button" role="radio" aria-checked={method === m} onClick={() => setMethod(m)}
              className={cn('h-10 flex-1 rounded-md border text-sm font-semibold uppercase focus-visible:ring-2 focus-visible:ring-harvest', method === m ? 'border-forest bg-forest text-white' : 'border-stone-300 text-ink-soft')}>{m}</button>
          ))}
        </div>
        <Field label="Reference (optional)"><Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UPI transaction id" /></Field>
      </form>
    </Dialog>
  )
}
