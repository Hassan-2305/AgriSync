import { useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { AlarmClockOff, ArrowRight, Check, CheckCheck, ChevronDown, RotateCcw } from 'lucide-react'
import { Badge, Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui'
import { acknowledgeAction, reopenAction, resolveAction, snoozeAction } from '../../services/analytics'
import { errorMessage } from '../../utils/errors'
import { formatDateTime, formatRelative } from '../../utils/format'
import { cn } from '../../utils/cn'

export const SEVERITY = {
  critical: { label: 'Critical', rail: 'before:bg-danger', box: 'border-danger-border bg-danger-soft/50', chip: 'bg-danger text-white' },
  high: { label: 'High', rail: 'before:bg-[#C8742B]', box: 'border-warning-border bg-warning-soft/60', chip: 'bg-[#C8742B] text-white' },
  medium: { label: 'Medium', rail: 'before:bg-harvest-500', box: 'border-stone-200 bg-white', chip: 'bg-harvest-100 text-warning ring-1 ring-inset ring-warning-border' },
  low: { label: 'Low', rail: 'before:bg-info', box: 'border-stone-200 bg-white', chip: 'bg-info-soft text-info ring-1 ring-inset ring-info-border' },
}
const SNOOZES = [{ h: 4, label: 'For 4 hours' }, { h: 24, label: 'Until tomorrow' }, { h: 72, label: 'For 3 days' }, { h: 168, label: 'For a week' }]
const STATUS_TONE = { acknowledged: 'info', resolved: 'success', snoozed: 'neutral' }

export function AlertCard({ alert, canAct, onChanged }) {
  const [busy, setBusy] = useState(false)
  const s = SEVERITY[alert.severity]
  const run = async (fn, message) => {
    setBusy(true)
    try { await fn(); toast.success(message); onChanged() } catch (e) { toast.error(errorMessage(e)); onChanged() } finally { setBusy(false) }
  }
  const open = alert.status === 'open'
  return (
    <li className={cn('relative overflow-hidden rounded-lg border py-4 pl-5 pr-4 shadow-sm before:absolute before:inset-y-0 before:left-0 before:w-1.5', s.box, s.rail, !open && 'opacity-80')}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider', s.chip)}>{s.label}</span>
        <span className="micro-label">{alert.type_label}</span>
        {!open && <Badge tone={STATUS_TONE[alert.status]}>{alert.status === 'snoozed' ? `Snoozed until ${formatDateTime(alert.snoozed_until)}` : alert.status === 'acknowledged' ? 'Acknowledged' : 'Resolved'}</Badge>}
        <span className="ml-auto text-xs text-ink-muted" title={formatDateTime(alert.timestamp)}>{formatRelative(alert.timestamp)}</span>
      </div>
      <h3 className="mt-2 font-display text-[0.95rem] font-bold leading-snug tracking-[-0.015em]"><span className="sr-only">{s.label}: </span>{alert.title}</h3>
      <p className="mt-1 text-sm leading-relaxed text-ink-soft">{alert.explanation}</p>
      <p className="mt-1.5 text-xs text-ink-muted">Related: <b className="text-ink-soft">{alert.entity.label}</b> ({alert.entity.type.replace('_', ' ')})</p>
      <p className="mt-2 rounded-md bg-white/70 px-3 py-2 text-sm text-ink ring-1 ring-inset ring-stone-200"><b>Recommended: </b>{alert.recommended_action}</p>
      {alert.note && <p className="mt-1.5 text-xs italic text-ink-muted">Note{alert.status_by ? ` from ${alert.status_by}` : ''}: {alert.note}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Link to={alert.link} className="press inline-flex h-9 items-center gap-1.5 rounded-md bg-forest px-3.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-forest-600">
          Go to workflow <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
        {canAct && open && <Button size="sm" variant="secondary" disabled={busy} icon={<Check className="h-4 w-4" />} onClick={() => run(() => acknowledgeAction(alert.key), 'Acknowledged')}>Acknowledge</Button>}
        {canAct && alert.status !== 'resolved' && <Button size="sm" variant="secondary" disabled={busy} icon={<CheckCheck className="h-4 w-4" />} onClick={() => run(() => resolveAction(alert.key), 'Marked resolved')}>Resolve</Button>}
        {canAct && alert.status !== 'resolved' && alert.status !== 'snoozed' && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button size="sm" variant="ghost" disabled={busy} icon={<AlarmClockOff className="h-4 w-4" />}>Snooze<ChevronDown className="h-3.5 w-3.5" aria-hidden /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="start">{SNOOZES.map((o) => <DropdownMenuItem key={o.h} onSelect={() => run(() => snoozeAction(alert.key, o.h), `Snoozed ${o.label.toLowerCase()}`)}>{o.label}</DropdownMenuItem>)}</DropdownMenuContent>
          </DropdownMenu>
        )}
        {canAct && !open && <Button size="sm" variant="ghost" disabled={busy} icon={<RotateCcw className="h-4 w-4" />} onClick={() => run(() => reopenAction(alert.key), 'Reopened')}>Reopen</Button>}
      </div>
    </li>
  )
}
