import { ArrowDownToLine, ArrowUpFromLine, History } from 'lucide-react'
import { Badge, Button } from '../ui'
import { formatDate } from '../../utils/format'
import { cn } from '../../utils/cn'
import { KIND_ICON, TOOL_STATUS, dayWord } from './toolStatus'

function ToolCard({ unit, isManager, onCheckout, onReturn, onHistory, onStatus }) {
  const st = TOOL_STATUS[unit.display_status] || TOOL_STATUS.available
  const Icon = KIND_ICON[unit.kind] || KIND_ICON.other
  const r = unit.current_rental
  const overdue = unit.display_status === 'overdue'
  return (
    <article className={cn('relative flex flex-col overflow-hidden rounded-md border bg-white shadow-sm transition-shadow duration-150 hover:shadow-md', overdue ? 'border-danger-border' : 'border-stone-200')}>
      <span className={cn('absolute inset-y-0 left-0 w-1.5', st.strip)} aria-hidden />
      <div className="flex flex-1 flex-col gap-3 py-3.5 pl-5 pr-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-kpi text-[1.625rem] leading-none">{unit.code}</p>
            <p className="mt-1 truncate text-xs text-ink-muted">{unit.name}</p>
          </div>
          <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-md', st.chip)}><Icon className="h-[18px] w-[18px]" aria-hidden /></span>
        </div>
        <div><Badge tone={st.tone} dot>{st.label}</Badge></div>
        <div className="min-h-[3.25rem] text-sm">
          {r ? (
            <>
              <p className="truncate font-semibold text-ink">{r.farmer_name}</p>
              <p className="truncate text-xs text-ink-muted">{r.village} - due {formatDate(r.expected_return_date)}</p>
              {r.days_overdue > 0 && <p className="mt-0.5 text-xs font-bold text-danger">{dayWord(r.days_overdue)} overdue</p>}
            </>
          ) : (
            <p className="text-xs leading-relaxed text-ink-muted">{unit.condition_notes || (unit.display_status === 'available' ? 'Ready for the counter.' : 'Not rentable right now.')}</p>
          )}
        </div>
        <div className="mt-auto flex items-center gap-2">
          {unit.display_status === 'available' && <Button size="sm" className="flex-1" icon={<ArrowUpFromLine className="h-3.5 w-3.5" />} onClick={() => onCheckout(unit)}>Check out</Button>}
          {isManager && unit.display_status === 'damaged' && <Button size="sm" variant="secondary" className="flex-1" onClick={() => onStatus(unit, 'under_repair')}>Send to repair</Button>}
          {isManager && ['damaged', 'under_repair', 'reserved'].includes(unit.display_status) && <Button size="sm" variant="secondary" className="flex-1" onClick={() => onStatus(unit, 'available')}>Mark available</Button>}
          {r && <Button size="sm" variant={overdue ? 'danger' : 'secondary'} className="flex-1" icon={<ArrowDownToLine className="h-3.5 w-3.5" />} onClick={() => onReturn(r.id)}>Return</Button>}
          <Button size="icon" variant="ghost" aria-label={`${unit.code} history`} onClick={() => onHistory(unit)}><History className="h-4 w-4" /></Button>
        </div>
      </div>
    </article>
  )
}

export function ToolBoard({ units, isManager, onCheckout, onReturn, onHistory, onStatus }) {
  const groups = [['sprayer', 'Battery sprayers'], ['pump', 'Water pumps'], ['other', 'Other tools']]
  return (
    <div className="space-y-7">
      {groups.map(([kind, title]) => {
        const list = units.filter((u) => u.kind === kind)
        if (!list.length) return null
        return (
          <section key={kind} aria-label={title}>
            <h3 className="micro-label mb-3 flex items-center gap-2"><span className="h-px w-4 bg-harvest" aria-hidden />{title} <span className="num text-ink-faint">{list.length}</span></h3>
            <div className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {list.map((u) => <ToolCard key={u.id} unit={u} isManager={isManager} onCheckout={onCheckout} onReturn={onReturn} onHistory={onHistory} onStatus={onStatus} />)}
            </div>
          </section>
        )
      })}
    </div>
  )
}
