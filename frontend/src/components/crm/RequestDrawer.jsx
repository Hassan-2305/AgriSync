import { useState } from 'react'
import { toast } from 'sonner'
import { ArrowRightCircle, Phone, Send } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button, Drawer, ErrorState, Input, Skeleton, buttonVariants } from '../ui'
import { RequestStatusBadge, REQUEST_STATUS, REQUEST_STATUS_ORDER, SourceIcon } from './meta'
import { useAsync } from '../../hooks/useAsync'
import { addRequestNote, getRequest, setRequestStatus } from '../../services/crm'
import { errorMessage } from '../../utils/errors'
import { formatDate, formatDateTime } from '../../utils/format'
import { cn } from '../../utils/cn'

function Row({ label, children }) {
  if (!children) return null
  return <div className="min-w-0"><dt className="micro-label">{label}</dt><dd className="mt-0.5 break-words text-sm">{children}</dd></div>
}

export function RequestDrawer({ requestId, onClose, onChanged, onConvert }) {
  const { data: r, loading, error, reload } = useAsync(() => getRequest(requestId), [requestId], { enabled: !!requestId })
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const act = async (fn, okMsg) => {
    setBusy(true)
    try { await fn(); toast.success(okMsg); await reload({ silent: true }); onChanged() } catch (err) { toast.error(errorMessage(err)) } finally { setBusy(false) }
  }

  return (
    <Drawer open={!!requestId} onOpenChange={(o) => !o && onClose()} title={r ? (r.caller_name || r.phone || `Request #${r.id}`) : 'Request'} description={r ? `${r.source_label} - logged ${formatDateTime(r.created_at)}` : undefined} width="lg">
      {loading ? <div className="space-y-3 p-5"><Skeleton className="h-24" /><Skeleton className="h-40" /></div> : error ? <ErrorState message={error} onRetry={reload} /> : r && (
        <div className="space-y-5 p-5">
          <div className="flex flex-wrap items-center gap-3">
            <SourceIcon source={r.source} withLabel /><RequestStatusBadge status={r.status} />
            {r.phone && <a href={`tel:${r.phone}`} className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'ml-auto')}><Phone className="h-3.5 w-3.5" aria-hidden /><span className="num">{r.phone}</span></a>}
          </div>

          <dl className="grid grid-cols-2 gap-4 rounded-md border border-stone-200 bg-white p-4">
            <Row label="Farmer">{r.farmer ? <Link className="font-semibold text-forest-600 underline-offset-2 hover:underline" to={`/farmers/${r.farmer}`}>{r.farmer_name}</Link> : 'Not registered'}</Row>
            <Row label="Village">{r.village_name}</Row>
            <Row label="Service">{r.service_name}</Row>
            <Row label="Quantity">{r.quantity ? `${r.quantity} ${r.quantity_unit}` : null}</Row>
            <Row label="Needed on">{r.required_date && formatDate(r.required_date)}</Row>
            <Row label="Crop">{r.crop}</Row>
            <Row label="Group">{r.group_name}</Row>
            <Row label="Field">{r.field_name}</Row>
            {r.notes && <div className="col-span-2"><dt className="micro-label">Notes</dt><dd className="mt-0.5 whitespace-pre-wrap text-sm">{r.notes}</dd></div>}
          </dl>
          {r.group_items?.length > 0 && <p className="text-xs text-ink-muted">Group request for {r.group_items.length} members.</p>}

          {r.status === 'converted' ? (
            <p className="rounded-md border border-success-border bg-success-soft px-3 py-2 text-sm text-success">Converted to booking <strong className="num">{r.booking_reference}</strong>. This request is now read-only.</p>
          ) : (
            <div className="space-y-3">
              <Button className="w-full" icon={<ArrowRightCircle className="h-4 w-4" />} onClick={() => onConvert(r)}>Convert to booking</Button>
              <div>
                <p className="micro-label mb-2">Move to</p>
                <div className="flex flex-wrap gap-2">
                  {REQUEST_STATUS_ORDER.filter((s) => s !== 'converted').map((s) => (
                    <Button key={s} size="sm" variant={r.status === s ? 'primary' : 'secondary'} disabled={busy || r.status === s}
                      onClick={() => act(() => setRequestStatus(r.id, s), `Marked ${REQUEST_STATUS[s].label.toLowerCase()}`)}>{REQUEST_STATUS[s].label}</Button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div>
            <p className="micro-label mb-2">History</p>
            <ol className="relative space-y-4 border-l-2 border-stone-200 pl-4">
              {r.events.map((e) => (
                <li key={e.id} className="relative">
                  <span className="absolute -left-[1.4rem] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-forest-400" aria-hidden />
                  <p className="text-sm font-medium">{e.kind === 'status' ? `${REQUEST_STATUS[e.from_status]?.label ?? e.from_status} to ${REQUEST_STATUS[e.to_status]?.label ?? e.to_status}` : e.kind === 'note' ? 'Note' : e.kind === 'converted' ? 'Converted' : 'Logged'}</p>
                  {e.message && <p className="text-sm text-ink-soft">{e.message}</p>}
                  <p className="num text-xs text-ink-muted">{formatDateTime(e.created_at)}{e.actor_name ? ` - ${e.actor_name}` : ''}</p>
                </li>
              ))}
            </ol>
            {r.status !== 'converted' && (
              <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (note.trim()) act(async () => { await addRequestNote(r.id, note.trim()); setNote('') }, 'Note added') }}>
                <Input aria-label="Add a note" placeholder="Add a note (called back, price shared...)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
                <Button type="submit" variant="secondary" size="icon" aria-label="Save note" disabled={busy || !note.trim()}><Send className="h-4 w-4" /></Button>
              </form>
            )}
          </div>
        </div>
      )}
    </Drawer>
  )
}
