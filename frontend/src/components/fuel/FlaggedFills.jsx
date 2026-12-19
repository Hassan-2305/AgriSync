import { useState } from 'react'
import { toast } from 'sonner'
import { CheckCircle2, ClipboardCheck, SearchCheck } from 'lucide-react'
import { Badge, Button, EmptyState, Field, Input, Dialog } from '../ui'
import { reviewFuelLog } from '../../services/fieldwork'
import { errorMessage } from '../../utils/errors'
import { formatDateTime, formatINR, formatNumber } from '../../utils/format'

/** Fills that tripped a review rule. Wording is deliberately neutral: a flag means "look at this", not "something is wrong". */
export function FlaggedFills({ rows, rules, onChanged }) {
  const [target, setTarget] = useState(null)
  if (!rows.length) {
    return <EmptyState icon={CheckCircle2} title="Nothing to review" description={`No fill breaks the review rules (consumption more than ${rules?.fuel_spike_pct ?? 40}% above the machine's own median, or two fills within ${rules?.fuel_repeat_window_hours ?? 24} hours with almost no engine hours between them).`} />
  }
  return (
    <>
      <ul className="divide-y divide-stone-200/80">
        {rows.map((r) => (
          <li key={r.id} className="py-4 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-ink">{r.equipment_label} <span className="font-sans font-normal text-ink-muted">· {formatDateTime(r.filled_at)}</span></p>
                <p className="num mt-0.5 text-sm text-ink-soft">{formatNumber(r.litres)} L · {formatINR(r.total_cost)}{r.meter_reading != null ? ` · meter ${r.meter_reading}` : ''}{r.operator ? ` · ${r.operator}` : ''}{r.booking_reference ? ` · ${r.booking_reference}` : ''}</p>
              </div>
              <Button size="sm" variant="secondary" icon={<ClipboardCheck className="h-4 w-4" />} onClick={() => setTarget(r)}>Record review</Button>
            </div>
            <ul className="mt-2 space-y-1.5">
              {r.flags.map((f) => (
                <li key={f.rule} className="flex items-start gap-2 rounded-md border border-warning-border bg-warning-soft px-3 py-2 text-sm text-warning">
                  <SearchCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span><Badge tone="warning" className="mr-2">{f.rule === 'repeat_fill' ? 'Repeat fill' : 'High consumption'}</Badge>{f.message}</span>
                </li>
              ))}
            </ul>
            {r.review_status === 'followup' && <p className="mt-2 text-xs font-semibold text-info">Follow-up noted: {r.review_note || 'no note'}</p>}
          </li>
        ))}
      </ul>
      <ReviewDialog target={target} onClose={() => setTarget(null)} onSaved={() => { setTarget(null); onChanged() }} />
    </>
  )
}

function ReviewDialog({ target, onClose, onSaved }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(null)
  const send = async (status) => {
    setBusy(status)
    try { await reviewFuelLog(target.id, { status, note }); toast.success(status === 'cleared' ? 'Marked as looked into' : 'Follow-up recorded'); setNote(''); onSaved() }
    catch (err) { toast.error(errorMessage(err)) } finally { setBusy(null) }
  }
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()} title="Record your review" description="A flag is only a prompt to check the slip, the meter and the job. Note what you found.">
      <div className="space-y-4">
        <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. second tank for the rotavator, slip checked" /></Field>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" loading={busy === 'followup'} onClick={() => send('followup')}>Needs follow-up</Button>
          <Button loading={busy === 'cleared'} onClick={() => send('cleared')}>Looked into - fine</Button>
        </div>
      </div>
    </Dialog>
  )
}
