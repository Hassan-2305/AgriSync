import { AlertOctagon, AlertTriangle, CheckCircle2, Info } from 'lucide-react'
import { cn } from '../../utils/cn'

const STYLES = {
  danger: { icon: AlertOctagon, box: 'border-danger-border bg-danger-soft', text: 'text-danger' },
  warning: { icon: AlertTriangle, box: 'border-warning-border bg-warning-soft', text: 'text-warning' },
  info: { icon: Info, box: 'border-info-border bg-info-soft', text: 'text-info' },
}

export function AlertsList({ alerts }) {
  if (!alerts.length) {
    return <p className="flex items-center gap-2 text-sm text-ink-muted"><CheckCircle2 className="h-4 w-4 text-success" aria-hidden />All clear. No operational alerts right now.</p>
  }
  return (
    <ul className="space-y-2">
      {alerts.map((a, i) => {
        const s = STYLES[a.level] ?? STYLES.info
        const Icon = s.icon
        return (
          <li key={i} className={cn('flex gap-3 rounded border px-3 py-2.5', s.box)}>
            <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', s.text)} aria-hidden />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink"><span className="sr-only">{a.level}: </span>{a.title}</p>
              {a.detail && <p className="text-xs text-ink-soft">{a.detail}</p>}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
