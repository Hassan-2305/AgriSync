import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input, Textarea } from '../ui'
import { markUnreachable, settlementPreview, writeOffRental } from '../../services/tools'
import { useAsync } from '../../hooks/useAsync'
import { useDebounce } from '../../hooks/useDebounce'
import { errorMessage } from '../../utils/errors'
import { formatINR } from '../../utils/format'
import { dayWord } from './toolStatus'

/** Manager decision for a tool that has not come back. Shows exactly what the policy does to the deposit before confirming. */
export function WriteOffDialog({ open, onOpenChange, rental, onDone }) {
  const [note, setNote] = useState('')
  const [loss, setLoss] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open && rental) { setNote(rental.unreachable_note || ''); setLoss('') } }, [open, rental])
  const dl = useDebounce(loss, 350)
  const { data: p } = useAsync(() => settlementPreview(rental.id, Number(dl) > 0 ? dl : undefined), [rental?.id, dl, open], { enabled: open && !!rental })
  if (!rental) return null

  const owed = p ? Math.max(0, p.total_charges - p.deposit_held) : 0
  const run = async (fn, msg) => {
    setBusy(true)
    try { await fn(); toast.success(msg); onOpenChange(false); onDone() } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="md" title={`Unreachable / write-off review - ${rental.tool_code}`}
      description={`${rental.farmer_name} (${rental.village}), ${dayWord(rental.days_overdue)} overdue`}
      footer={<>
        <Button variant="secondary" onClick={() => onOpenChange(false)}>Close</Button>
        {rental.status === 'open' && <Button variant="secondary" loading={busy} onClick={() => run(() => markUnreachable(rental.id, note), 'Marked unreachable')}>Mark unreachable</Button>}
        <Button variant="danger" loading={busy} onClick={() => run(() => writeOffRental(rental.id, { note, loss_amount: loss || 0 }), 'Written off')}>Write off tool</Button>
      </>}>
      <div className="space-y-4">
        <div className="rounded-md border border-warning-border bg-warning-soft px-3 py-2.5 text-sm text-warning">
          <p className="font-semibold">Policy on write-off</p>
          <p className="mt-1">The whole deposit ({formatINR(rental.deposit_collected ? rental.deposit_amount : 0)}) is retained and is not refunded. Rental and late days up to today, plus any tool-loss amount, are charged; anything above the deposit stays owed by the farmer.</p>
        </div>
        <Field label="Tool-loss amount (optional, Rs)" hint="Capped at the tool's replacement value."><Input type="number" min="0" step="1" value={loss} onChange={(e) => setLoss(e.target.value)} /></Field>
        {p && (
          <dl className="divide-y divide-stone-200 rounded-md border border-stone-200 text-sm">
            <div className="flex justify-between px-3 py-2"><dt>Charges to date</dt><dd className="num font-semibold">{formatINR(p.total_charges)}</dd></div>
            <div className="flex justify-between px-3 py-2"><dt>Deposit retained</dt><dd className="num">{formatINR(p.deposit_held)}</dd></div>
            <div className="flex justify-between px-3 py-2 font-bold"><dt>Farmer would still owe</dt><dd className="num">{formatINR(owed)}</dd></div>
          </dl>
        )}
        <Field label="Note for the record"><Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Attempts made, who was contacted" /></Field>
      </div>
    </Dialog>
  )
}
