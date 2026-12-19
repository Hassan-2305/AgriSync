import { useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Check, Smartphone } from 'lucide-react'
import { Badge, Button, ConfirmDialog } from '../ui'
import { resolveSyncConflict } from '../../services/review'
import { errorMessage } from '../../utils/errors'
import { formatDateTime } from '../../utils/format'
import { cn } from '../../utils/cn'
import { CONFLICT_LABEL, CONFLICT_TONE, OP_LABEL, payloadLines } from './reviewMeta'

/** Offline entries the server could not apply cleanly. Marking one reviewed only clears it from the queue - it never applies the entry. */
export function ConflictList({ rows, onChanged }) {
  const [target, setTarget] = useState(null)
  const [busy, setBusy] = useState(false)
  const confirm = async () => {
    setBusy(true)
    try { await resolveSyncConflict(target.id); toast.success('Marked as reviewed'); setTarget(null); onChanged() } catch (err) { toast.error(errorMessage(err)) } finally { setBusy(false) }
  }
  return (
    <>
      <ul className="space-y-3">
        {rows.map((r) => {
          const lines = payloadLines(r.payload)
          return (
            <li key={r.id} className={cn('rounded-lg border bg-white p-4', r.resolved ? 'border-stone-200 opacity-75' : 'border-stone-200')}>
              <div className="flex flex-wrap items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-stone-100 text-ink-soft" aria-hidden><Smartphone className="h-4 w-4" /></span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-display text-base font-bold tracking-[-0.015em]">{OP_LABEL[r.type] ?? r.type}</span>
                    {r.booking && <span className="text-sm text-ink-muted">on <span className="num font-semibold text-ink">{r.booking}</span></span>}
                    <Badge tone={CONFLICT_TONE[r.status] ?? 'neutral'} dot>{CONFLICT_LABEL[r.status] ?? r.status}</Badge>
                    {r.resolved && <Badge tone="success">Reviewed</Badge>}
                  </p>
                  <p className="mt-1 text-sm text-ink-soft">{r.message}</p>
                  <p className="mt-1 text-xs text-ink-muted">
                    From {r.user} - received {formatDateTime(r.received_at)}{r.client_timestamp ? `, entered on the phone ${formatDateTime(r.client_timestamp)}` : ''}
                  </p>
                  {lines.length > 0 && (
                    <dl className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 rounded-md bg-stone-50 px-3 py-2 text-xs">
                      {lines.map(([k, v]) => <div key={k} className="flex gap-1.5"><dt className="capitalize text-ink-muted">{k}:</dt><dd className="num font-semibold">{v}</dd></div>)}
                    </dl>
                  )}
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {r.booking && <Link to={`/bookings?search=${encodeURIComponent(r.booking)}`} className="inline-flex h-10 items-center rounded-md border border-stone-300 bg-white px-3 text-sm font-semibold text-ink hover:bg-stone-50">Open booking</Link>}
                  {!r.resolved && <Button variant="secondary" icon={<Check className="h-4 w-4" />} onClick={() => setTarget(r)}>Mark reviewed</Button>}
                </div>
              </div>
            </li>
          )
        })}
      </ul>
      <ConfirmDialog
        open={!!target} onOpenChange={(o) => !o && setTarget(null)} tone="primary" loading={busy} confirmLabel="Mark reviewed" onConfirm={confirm}
        title="Mark this entry as reviewed?"
        description="The entry stays unapplied: the job keeps the state the office gave it. This only removes it from the queue. If the phone data matters, correct the job by hand first."
      />
    </>
  )
}
