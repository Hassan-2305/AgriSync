import { useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangle, CheckCircle2, CloudOff, Loader2, RefreshCw, RotateCcw, Trash2, Wifi } from 'lucide-react'
import { dismissOp, flush, refreshJobs, retryOp } from '../../offline/queue'
import { formatDateTime, formatRelative } from '../../utils/format'
import { BigButton } from './common'
import { OP_LABEL } from './jobState'

const label = (op, refs) => `${OP_LABEL[op.type] || op.type} · ${refs[op.booking_id] || `job ${op.booking_id}`}`

function OpRow({ op, refs, userId }) {
  const [busy, setBusy] = useState(false)
  const needsAttention = op.status === 'failed' || op.status === 'conflict'
  const dismiss = async () => {
    if (!window.confirm('Remove this entry from your phone? It will NOT be sent to the office.')) return
    await dismissOp(userId, op.op_id)
  }
  return (
    <li className="rounded-xl border-2 border-stone-200 bg-white p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-base font-bold text-ink">{label(op, refs)}</p>
          <p className="text-sm text-ink-muted">{formatDateTime(op.timestamp)}{op.status === 'pending' && op.retries ? ` · tried ${op.retries}x` : ''}</p>
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-extrabold ${op.status === 'synced' ? 'bg-success-soft text-success' : needsAttention ? 'bg-danger-soft text-danger' : 'bg-harvest-100 text-warning'}`}>
          {op.status === 'conflict' ? 'Needs review' : op.status === 'failed' ? 'Not accepted' : op.status}
        </span>
      </div>
      {op.last_error && <p className="mt-2 rounded-lg bg-stone-100 px-3 py-2 text-sm font-semibold text-ink-soft">{op.last_error}</p>}
      {op.status === 'conflict' && <p className="mt-1 text-sm text-ink-muted">Kept for the office to review. Nothing was lost.</p>}
      {needsAttention && (
        <div className="mt-2 flex gap-2">
          {op.retryable !== false && (
            <button type="button" disabled={busy} onClick={async () => { setBusy(true); await retryOp(userId, op.op_id); setBusy(false) }} className="press flex min-h-[2.75rem] flex-1 items-center justify-center gap-2 rounded-lg border-2 border-stone-300 text-base font-bold active:bg-stone-100"><RotateCcw className="h-4 w-4" aria-hidden />Retry</button>
          )}
          <button type="button" onClick={dismiss} className="press flex min-h-[2.75rem] flex-1 items-center justify-center gap-2 rounded-lg border-2 border-stone-300 text-base font-bold text-danger active:bg-stone-100"><Trash2 className="h-4 w-4" aria-hidden />Remove</button>
        </div>
      )}
    </li>
  )
}

export function SyncPanel({ userId, queue, jobs, online, syncing, lastSynced }) {
  const [busy, setBusy] = useState(false)
  const refs = Object.fromEntries((jobs || []).map((j) => [j.id, j.reference]))
  const attention = queue.filter((o) => o.status === 'failed' || o.status === 'conflict')
  const waiting = queue.filter((o) => o.status === 'pending' || o.status === 'syncing')
  const synced = queue.filter((o) => o.status === 'synced').reverse()

  const syncNow = async () => {
    setBusy(true)
    try {
      await flush(userId)
      await refreshJobs(userId)
      toast.success('Up to date')
    } catch { toast.error('Could not reach the server. Your entries are safe on this phone.') } finally { setBusy(false) }
  }

  return (
    <div className="space-y-4 animate-fade-in">
      <div className={`flex items-center gap-3 rounded-2xl border-2 p-4 ${online ? 'border-success bg-success-soft' : 'border-harvest bg-harvest-50'}`}>
        {online ? <Wifi className="h-7 w-7 text-success" aria-hidden /> : <CloudOff className="h-7 w-7 text-warning" aria-hidden />}
        <div className="min-w-0">
          <p className="font-display text-lg font-extrabold text-ink">{online ? 'Online' : 'Offline - working from this phone'}</p>
          <p className="text-sm text-ink-soft">{lastSynced ? `Jobs updated ${formatRelative(lastSynced)}` : 'Jobs have not been downloaded yet'}</p>
        </div>
      </div>
      <BigButton onClick={syncNow} loading={busy || syncing} disabled={!online} icon={RefreshCw}>Sync now</BigButton>
      {!online && <p className="text-center text-sm text-ink-muted">Everything you do is saved here and sent automatically when the internet is back.</p>}

      {attention.length > 0 && (
        <section aria-label="Needs attention">
          <h3 className="mb-2 flex items-center gap-2 font-display text-lg font-extrabold text-danger"><AlertTriangle className="h-5 w-5" aria-hidden />Needs attention ({attention.length})</h3>
          <ul className="space-y-2">{attention.map((o) => <OpRow key={o.op_id} op={o} refs={refs} userId={userId} />)}</ul>
        </section>
      )}
      <section aria-label="Waiting to sync">
        <h3 className="mb-2 flex items-center gap-2 font-display text-lg font-extrabold text-ink">{syncing ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : null}Waiting to sync ({waiting.length})</h3>
        {waiting.length ? <ul className="space-y-2">{waiting.map((o) => <OpRow key={o.op_id} op={o} refs={refs} userId={userId} />)}</ul>
          : <p className="rounded-xl bg-white p-4 text-base text-ink-muted"><CheckCircle2 className="mr-2 inline h-5 w-5 text-success" aria-hidden />Nothing waiting. All your work is with the office.</p>}
      </section>
      {synced.length > 0 && (
        <section aria-label="Recently synced">
          <h3 className="mb-2 font-display text-lg font-extrabold text-ink">Recently sent</h3>
          <ul className="space-y-2">{synced.slice(0, 8).map((o) => <OpRow key={o.op_id} op={o} refs={refs} userId={userId} />)}</ul>
        </section>
      )}
    </div>
  )
}
