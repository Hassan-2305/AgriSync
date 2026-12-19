import { ArrowDownToLine, Gavel, MessageSquareText, Phone } from 'lucide-react'
import { Badge, Button, EmptyState } from '../ui'
import { formatDate } from '../../utils/format'
import { cn } from '../../utils/cn'
import { dayWord } from './toolStatus'

/** Who has what: every tool out, overdue first. Cards on every width (counter staff are on phones). */
export function OutPanel({ rows, isManager, onChase, onReturn, onReview }) {
  if (!rows.length) return <EmptyState title="Every tool is in the shed" description="When a tool goes out it shows up here with the farmer, village and phone." />
  return (
    <ul className="grid gap-3 lg:grid-cols-2">
      {rows.map((r) => {
        const late = r.days_overdue > 0
        return (
          <li key={r.id} className={cn('rounded-md border bg-white p-4 shadow-sm', late ? 'border-danger-border' : 'border-stone-200')}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2"><span className="font-kpi text-xl">{r.tool_code}</span>
                  {r.status === 'unreachable' && <Badge tone="danger" dot>Unreachable</Badge>}
                  {r.review_suggested && r.status !== 'unreachable' && <Badge tone="warning" dot>Review suggested</Badge>}
                </p>
                <p className="mt-1.5 truncate text-sm font-semibold text-ink">{r.farmer_name}</p>
                <p className="truncate text-xs text-ink-muted">{r.village} - <a className="font-medium text-forest-700 underline-offset-2 hover:underline" href={`tel:${r.farmer_phone}`}>{r.farmer_phone}</a></p>
              </div>
              <div className="shrink-0 text-right">
                {late ? <><p className="font-kpi text-3xl leading-none text-danger">{r.days_overdue}</p><p className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-danger">{r.days_overdue === 1 ? 'day late' : 'days late'}</p></>
                  : <><p className="text-xs font-semibold text-success">On time</p><p className="mt-1 text-xs text-ink-muted">due {formatDate(r.expected_return_date)}</p></>}
              </div>
            </div>
            {late && <p className="mt-2 text-xs text-ink-muted">Was due {formatDate(r.expected_return_date)} ({dayWord(r.days_overdue)} ago)</p>}
            {r.unreachable_note && <p className="mt-2 rounded bg-stone-50 px-2 py-1.5 text-xs text-ink-soft">{r.unreachable_note}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" icon={<MessageSquareText className="h-3.5 w-3.5" />} onClick={() => onChase(r)}>Chase</Button>
              <Button size="sm" variant="secondary" icon={<Phone className="h-3.5 w-3.5" />} onClick={() => { window.location.href = `tel:${r.farmer_phone}` }}>Call</Button>
              <Button size="sm" icon={<ArrowDownToLine className="h-3.5 w-3.5" />} onClick={() => onReturn(r.id)}>Return</Button>
              {isManager && (late || r.status === 'unreachable') && <Button size="sm" variant="danger" icon={<Gavel className="h-3.5 w-3.5" />} onClick={() => onReview(r)}>Write-off review</Button>}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
