import { CheckCircle2, CircleAlert, X } from 'lucide-react'
import { Button, Panel } from '../ui'
import { istDateKey } from './timelineUtils'
import { formatDate, formatTime } from '../../utils/format'

/** What the automatic allocation did: one line per booking, scheduled or left pending with the reason. */
export function AllocationResult({ result, onDismiss, onShowDate }) {
  return (
    <Panel flush title="Automatic allocation result" caption={`${result.scheduled} scheduled, ${result.unscheduled} left pending`}
      action={<Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Dismiss allocation result" onClick={onDismiss}><X className="h-4 w-4" /></Button>}>
      {result.results.length === 0 ? (
        <p className="px-4 py-4 text-sm text-ink-muted">There were no pending bookings to allocate.</p>
      ) : (
        <ul className="thin-scroll max-h-72 divide-y divide-stone-200 overflow-y-auto">
          {result.results.map((r) => (
            <li key={r.booking} className="flex gap-3 px-4 py-2.5">
              {r.scheduled ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-label="Scheduled" /> : <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-label="Left pending" />}
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold"><span className="num font-mono text-xs text-forest-700">{r.reference}</span> {r.farmer_name}</p>
                {r.scheduled ? (
                  <p className="num text-xs text-ink-soft">
                    {formatDate(r.start)}, {formatTime(r.start)} to {formatTime(r.end)}
                    {r.equipment?.length > 0 && <> - {r.equipment.join(', ')}</>}{r.operator && <> - {r.operator}</>}
                  </p>
                ) : <p className="text-xs text-ink-soft">{r.message}</p>}
              </div>
              {r.scheduled && <Button variant="link" size="sm" className="shrink-0 text-xs" onClick={() => onShowDate(istDateKey(r.start))}>Show</Button>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
