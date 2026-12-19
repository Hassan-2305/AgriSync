import { useEffect, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { Button, Panel } from '../ui'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { cn } from '../../utils/cn'
import { dt } from './shared'

const KIND = {
  weather: 'bg-info', demand: 'bg-info', declare: 'bg-info', map: 'bg-info', checkout: 'bg-info', billing: 'bg-info', start: 'bg-info',
  plan: 'bg-forest-700', apply: 'bg-forest-700', recover: 'bg-success', verify: 'bg-success', settle: 'bg-success', payment: 'bg-success', collected: 'bg-success',
  breakdown: 'bg-danger', shortage: 'bg-danger', unresolved: 'bg-danger', impact: 'bg-warning', due: 'bg-warning', downtime: 'bg-warning', return: 'bg-warning',
}

/** Event-to-resolution timeline. Steps appear one by one; with prefers-reduced-motion everything is shown at once. */
export default function Timeline({ events, runId }) {
  const reduce = useMediaQuery('(prefers-reduced-motion: reduce)')
  const [shown, setShown] = useState(0)
  const [replay, setReplay] = useState(0)
  const total = events?.length || 0

  useEffect(() => {
    if (reduce) { setShown(total); return undefined }
    setShown(0)
    const t = setInterval(() => setShown((s) => { if (s >= total) { clearInterval(t); return s } return s + 1 }), 260)
    return () => clearInterval(t)
  }, [runId, replay, reduce, total])

  return (
    <Panel title="Event to resolution" caption="Timeline (simulated)"
      action={!reduce && <Button variant="ghost" size="sm" icon={<RotateCcw className="h-4 w-4" />} onClick={() => setReplay((n) => n + 1)}>Replay</Button>}>
      <ol className="relative space-y-0" aria-label="Simulation timeline">
        {(events || []).map((e, i) => {
          const visible = i < shown
          return (
            <li key={e.seq} className={cn('relative flex gap-3 pb-4 last:pb-0 transition-all duration-200', visible ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0')} aria-hidden={!visible}>
              <div className="flex flex-col items-center">
                <span className={cn('mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full', KIND[e.kind] || 'bg-stone-400')} />
                {i < total - 1 && <span className="mt-1 w-px flex-1 bg-stone-200" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink break-words">{e.label}</p>
                {e.detail && <p className="text-sm text-ink-muted break-words">{e.detail}</p>}
                <p className="num text-xs text-ink-faint">{dt(e.at)} · simulated clock</p>
              </div>
            </li>
          )
        })}
      </ol>
    </Panel>
  )
}
