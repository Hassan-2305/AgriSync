import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { AlertCircle, CalendarCheck, CheckCircle2, ChevronDown, CircleAlert, Sparkles } from 'lucide-react'
import { Badge, Button, Dialog, ErrorState, Skeleton } from '../ui'
import { ExplanationPanel } from './ExplanationPanel'
import { URGENCY } from './timelineUtils'
import { applyPlan, previewPlan } from '../../services/scheduling'
import { errorMessage } from '../../utils/errors'
import { formatDate, formatTime } from '../../utils/format'
import { cn } from '../../utils/cn'

function Item({ item, checked, onCheck, open, onToggle }) {
  const q = item.explanation?.queue
  const urgency = URGENCY[q?.effective_urgency ?? 0]
  return (
    <li className="bg-white">
      <div className="flex items-start gap-3 px-4 py-3">
        <input type="checkbox" className="mt-1.5 h-4 w-4 accent-forest" checked={checked} disabled={!item.scheduled} onChange={(e) => onCheck(e.target.checked)}
          aria-label={`Include ${item.reference} in the approval`} />
        <span className="num mt-0.5 w-7 shrink-0 text-center font-display text-xl font-extrabold leading-none text-harvest-500" title="Dispatch position">{String(q?.position ?? '').padStart(2, '0')}</span>
        <button type="button" onClick={onToggle} aria-expanded={open} className="min-w-0 flex-1 text-left">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="num rounded bg-stone-100 px-1.5 font-mono text-xs font-bold text-forest-700">{item.reference}</span>
            <span className="font-semibold">{item.farmer_name}</span>
            <span className="text-xs text-ink-muted">{item.village_name} - {item.service_name}</span>
            {q?.effective_urgency > 0 && <Badge tone={urgency.tone}>{urgency.label}</Badge>}
          </p>
          {item.scheduled ? (
            <p className="num mt-1 text-sm text-ink-soft"><span className="font-semibold text-ink">{formatDate(item.start)}, {formatTime(item.start)} to {formatTime(item.end)}</span>
              {' - '}{item.equipment.map((m) => m.code).join(', ')}{item.operator ? ` + ${item.operator.name}` : ''}
              {item.explanation?.travel?.minutes > 0 && <span className="text-ink-muted"> - est. travel {item.explanation.travel.minutes} min</span>}</p>
          ) : <p className="mt-1 flex items-start gap-1.5 text-sm text-warning"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{item.message}</p>}
        </button>
        <button type="button" onClick={onToggle} aria-label={open ? 'Hide reasoning' : 'Show reasoning'} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-ink-muted hover:bg-stone-100">
          <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
        </button>
      </div>
      {open && <div className="border-t border-stone-100 bg-canvas px-4 py-3 pl-[4.25rem]"><ExplanationPanel explanation={item.explanation} /></div>}
    </li>
  )
}

/**
 * PREVIEW -> REVIEW -> APPROVE. The preview wrote nothing; "Approve and apply" makes the backend re-validate every
 * selected item against the current state, and this dialog then shows which ones no longer fit.
 */
export function PlanReviewDialog({ open, onClose, bookingIds, onApplied, onShowDate }) {
  const [plan, setPlan] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [applying, setApplying] = useState(false)
  const [selected, setSelected] = useState({})
  const [openItems, setOpenItems] = useState({})
  const [done, setDone] = useState(null)

  useEffect(() => {
    if (!open) return undefined
    let alive = true
    setPlan(null); setDone(null); setError(''); setOpenItems({}); setLoading(true)
    previewPlan(bookingIds).then((p) => {
      if (!alive) return
      setPlan(p)
      setSelected(Object.fromEntries(p.items.filter((i) => i.scheduled).map((i) => [i.booking, true])))
    }).catch((e) => alive && setError(errorMessage(e))).finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [open, bookingIds])

  const chosen = useMemo(() => Object.keys(selected).filter((k) => selected[k]).map(Number), [selected])

  const apply = async () => {
    setApplying(true)
    try {
      const res = await applyPlan(plan.id, chosen)
      setDone(res.result)
      onApplied?.(res.result)
      if (res.result.applied.length) toast.success(`${res.result.applied.length} booking${res.result.applied.length === 1 ? '' : 's'} scheduled`)
      if (res.result.failed.length) toast.warning(`${res.result.failed.length} no longer fit and were left pending`)
    } catch (e) {
      toast.error(errorMessage(e))
    } finally { setApplying(false) }
  }

  const footer = done
    ? <Button onClick={onClose}>Close</Button>
    : <>
        <Button variant="secondary" onClick={onClose} disabled={applying}>Discard preview</Button>
        <Button icon={<CalendarCheck className="h-4 w-4" />} loading={applying} disabled={!plan || chosen.length === 0} onClick={apply}>Approve and apply ({chosen.length})</Button>
      </>

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} size="xl" title="Autopilot plan - review before applying"
      description="This is a preview. Nothing is booked until you approve. Each item is checked again against the live schedule when you apply." footer={footer}>
      {error ? <ErrorState message={error} />
        : loading || !plan ? <div className="space-y-3"><Skeleton className="h-16" /><Skeleton className="h-16" /><Skeleton className="h-16" /></div>
        : done ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-lg border border-success-border bg-success-soft px-4 py-3">
              <CheckCircle2 className="h-5 w-5 text-success" aria-hidden />
              <p className="text-sm"><span className="num font-bold">{done.applied.length}</span> scheduled, <span className="num font-bold">{done.failed.length}</span> could not be applied.</p>
            </div>
            {done.applied.length > 0 && <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">{done.applied.map((a) => (
              <li key={a.booking} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span><span className="num mr-2 rounded bg-stone-100 px-1.5 font-mono text-xs font-bold text-forest-700">{a.reference}</span>{a.farmer_name}<span className="num text-ink-muted"> - {formatDate(a.start)}, {formatTime(a.start)}</span></span>
                <Button size="sm" variant="secondary" onClick={() => { onShowDate?.(a.start); onClose() }}>Show</Button>
              </li>))}</ul>}
            {done.failed.length > 0 && (
              <div>
                <p className="micro-label mb-2 flex items-center gap-2 text-warning"><CircleAlert className="h-4 w-4" aria-hidden />No longer fit (left pending, nothing was changed)</p>
                <ul className="space-y-2">{done.failed.map((f) => (
                  <li key={f.booking} className="rounded-lg border border-warning-border bg-warning-soft px-4 py-3 text-sm">
                    <p><span className="num mr-2 rounded bg-white px-1.5 font-mono text-xs font-bold text-forest-700">{f.reference}</span>{f.farmer_name}</p>
                    <p className="mt-1 text-xs text-ink">{f.reason}</p>
                    {f.issues?.length > 1 && <ul className="mt-1 list-disc pl-5 text-xs text-ink-muted">{f.issues.slice(1).map((i) => <li key={i.text}>{i.text}</li>)}</ul>}
                  </li>))}</ul>
                <p className="mt-2 text-xs text-ink-muted">Run a new preview to get a fresh proposal for these.</p>
              </div>
            )}
          </div>
        ) : plan.items.length === 0 ? <p className="py-8 text-center text-sm text-ink-muted">There are no pending bookings to plan.</p>
        : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-gradient-to-br from-forest to-forest-600 px-4 py-3 text-white">
              <Sparkles className="h-4 w-4 text-harvest-200" aria-hidden />
              <p className="num text-sm"><span className="font-bold">{plan.summary.schedulable}</span> of {plan.summary.total} can be scheduled
                {plan.summary.unschedulable > 0 && <> - <span className="font-bold text-harvest-200">{plan.summary.unschedulable}</span> cannot</>}
                {plan.summary.reordered > 0 && <> - {plan.summary.reordered} served out of arrival order (urgency)</>}
                {plan.summary.travel_minutes_estimate > 0 && <> - est. travel {plan.summary.travel_minutes_estimate} min total</>}</p>
            </div>
            <ul className="divide-y divide-stone-200 overflow-hidden rounded-lg border border-stone-200">
              {plan.items.map((item) => (
                <Item key={item.booking} item={item} checked={!!selected[item.booking]} onCheck={(v) => setSelected((s) => ({ ...s, [item.booking]: v }))}
                  open={!!openItems[item.booking]} onToggle={() => setOpenItems((o) => ({ ...o, [item.booking]: !o[item.booking] }))} />
              ))}
            </ul>
          </div>
        )}
    </Dialog>
  )
}
