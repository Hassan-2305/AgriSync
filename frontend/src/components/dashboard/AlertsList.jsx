import { AlertOctagon, AlertTriangle, CheckCircle2, Info } from 'lucide-react'
import { cn } from '../../utils/cn'

const STYLES = {
  danger: { icon: AlertOctagon, label: 'Critical', box: 'border-danger-border bg-danger-soft/70 before:bg-danger', text: 'text-danger', chip: 'bg-danger text-white' },
  warning: { icon: AlertTriangle, label: 'Warning', box: 'border-warning-border bg-warning-soft/80 before:bg-harvest-500', text: 'text-warning', chip: 'bg-harvest-100 text-warning ring-1 ring-inset ring-warning-border' },
  info: { icon: Info, label: 'Info', box: 'border-info-border bg-info-soft/80 before:bg-info', text: 'text-info', chip: 'bg-white text-info ring-1 ring-inset ring-info-border' },
}

export function AlertsList({ alerts }) {
  if (!alerts.length) {
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-full border border-success-border bg-success-soft"><CheckCircle2 className="h-5 w-5 text-success" aria-hidden /></span>
        <div><p className="font-display text-sm font-bold">All clear</p><p className="mt-0.5 text-sm text-ink-muted">No operational alerts right now.</p></div>
      </div>
    )
  }
  return (
    <ul className="space-y-2.5">
      {alerts.map((a, i) => {
        const s = STYLES[a.level] ?? STYLES.info
        const Icon = s.icon
        return (
          <li key={i} className={cn('relative flex gap-3 overflow-hidden rounded-md border py-3 pl-4 pr-3 before:absolute before:inset-y-0 before:left-0 before:w-1', s.box)}>
            <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', s.text)} aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className={cn('rounded-full px-1.5 py-px text-[10px] font-bold uppercase tracking-wider', s.chip)} aria-hidden>{s.label}</span>
                <p className="text-sm font-semibold leading-snug text-ink"><span className="sr-only">{a.level}: </span>{a.title}</p>
              </div>
              {a.detail && <p className="mt-1 text-xs leading-relaxed text-ink-soft">{a.detail}</p>}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
