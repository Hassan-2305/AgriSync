import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { CheckCircle2, MoveRight, XCircle } from 'lucide-react'
import { Badge, Button, Dialog, Field, Input, Skeleton } from '../ui'
import { fromIstInput, toIstInput } from '../bookings/bookingUtils'
import { rescheduleBooking, validateMove } from '../../services/scheduling'
import { useDebounce } from '../../hooks/useDebounce'
import { errorMessage } from '../../utils/errors'
import { formatDate, formatTime } from '../../utils/format'

/**
 * Move a SCHEDULED booking: to another time, and/or onto another machine/operator (drag and drop fills these in).
 * The backend dry-runs the move with the same engine that scheduled it; the button is only enabled when it passes.
 */
export function MoveDialog({ target, onClose, onMoved }) {
  const [start, setStart] = useState('')
  const [check, setCheck] = useState(null)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const debounced = useDebounce(start, 350)

  useEffect(() => { if (target) { setStart(toIstInput(target.start)); setCheck(null); setError('') } }, [target])

  useEffect(() => {
    if (!target || !debounced) return undefined
    let alive = true
    setChecking(true); setError('')
    validateMove({ booking: target.booking, start: fromIstInput(debounced), equipment_ids: target.equipment_ids, operator_id: target.operator_id })
      .then((r) => alive && setCheck(r)).catch((e) => alive && (setCheck(null), setError(errorMessage(e)))).finally(() => alive && setChecking(false))
    return () => { alive = false }
  }, [target, debounced])

  const confirm = async () => {
    setSaving(true)
    try {
      const res = await rescheduleBooking({ booking: target.booking, start: fromIstInput(start), equipment_ids: target.equipment_ids, operator_id: target.operator_id })
      toast.success(res.message)
      onMoved(res)
      onClose()
    } catch (e) { setError(errorMessage(e)) } finally { setSaving(false) }
  }

  const p = check?.proposed
  const stale = start !== debounced || checking
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()} size="md" title={`Reschedule ${target?.reference ?? ''}`}
      description={target ? `${target.farmer_name}. The old slot is freed and the new one booked in one step, only if every rule still holds.` : ''}
      footer={<>
        <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button icon={<MoveRight className="h-4 w-4" />} loading={saving} disabled={!check?.valid || stale} onClick={confirm}>Confirm move</Button>
      </>}>
      <div className="space-y-4">
        <Field label="New start" hint="Working hours are 06:00 to 18:00. The job keeps its length.">
          <Input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        {error && <p role="alert" className="rounded border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        {stale && !error ? <Skeleton className="h-24" /> : check && (
          <div className={`rounded-lg border px-4 py-3 ${check.valid ? 'border-success-border bg-success-soft' : 'border-danger-border bg-danger-soft'}`} aria-live="polite">
            <p className="flex items-center gap-2 text-sm font-bold">
              {check.valid ? <CheckCircle2 className="h-4 w-4 text-success" aria-hidden /> : <XCircle className="h-4 w-4 text-danger" aria-hidden />}
              {check.valid ? 'This move is valid' : 'This move is not possible'}
            </p>
            {p && <p className="num mt-1 text-sm text-ink-soft">{formatDate(p.start)}, {formatTime(p.start)} to {formatTime(p.end)} - {p.equipment.map((m) => m.code).join(', ')}{p.operator ? ` + ${p.operator.name}` : ''}
              {p.travel_minutes > 0 && <> <Badge tone="warning" className="ml-1">est. travel {p.travel_minutes} min</Badge></>}</p>}
            {check.issues.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink">{check.issues.map((i) => <li key={i.text}>{i.text}</li>)}</ul>}
          </div>
        )}
      </div>
    </Dialog>
  )
}
