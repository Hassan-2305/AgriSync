import { useState } from 'react'
import { toast } from 'sonner'
import { RotateCcw, Trash2 } from 'lucide-react'
import { Badge, Button, ConfirmDialog, EmptyState, Panel } from '../ui'
import { deleteRun, resetSimulator } from '../../services/simulator'
import { errorMessage } from '../../utils/errors'
import { formatDateTime } from '../../utils/format'

export default function RunHistory({ runs, activeId, onOpen, onChanged }) {
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)

  const reset = async () => {
    setBusy(true)
    try {
      const r = await resetSimulator()
      toast.success(`${r.deleted} stored simulation run(s) deleted. Live records were not touched.`)
      setConfirm(false)
      onChanged(true)
    } catch (err) { toast.error(errorMessage(err)) } finally { setBusy(false) }
  }
  const remove = async (id) => {
    try { await deleteRun(id); onChanged(id === activeId) } catch (err) { toast.error(errorMessage(err)) }
  }

  return (
    <Panel title="Run history" caption="Stored simulation results (SIMULATED)"
      action={<Button variant="secondary" size="sm" icon={<RotateCcw className="h-4 w-4" />} onClick={() => setConfirm(true)} disabled={!runs?.length}>Reset simulator</Button>}>
      {!runs?.length ? (
        <EmptyState title="No runs yet" description="Pick a scenario and press Run. Results are stored here until you reset." />
      ) : (
        <ul className="divide-y divide-stone-200/80">
          {runs.map((r) => (
            <li key={r.id} className="flex min-w-0 items-center gap-2 py-1.5">
              <button type="button" onClick={() => onOpen(r.id)} aria-current={r.id === activeId}
                className="min-h-[2.75rem] min-w-0 flex-1 rounded px-2 text-left hover:bg-stone-50">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-ink">{r.title}</span>
                  <Badge tone={r.status === 'completed' ? 'success' : 'danger'}>{r.status}</Badge>
                  <Badge tone="warning">Simulated</Badge>
                </span>
                <span className="num block text-xs text-ink-muted">Seed {r.seed} · {formatDateTime(r.started_at)}{r.headline ? ` · ${r.headline.slice(0, 90)}${r.headline.length > 90 ? '...' : ''}` : ''}</span>
              </button>
              <Button variant="ghost" size="icon" aria-label={`Delete run ${r.id}`} onClick={() => remove(r.id)}><Trash2 className="h-4 w-4" /></Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Reset the simulator?" tone="danger" confirmLabel="Delete all runs" loading={busy} onConfirm={reset}
        description="Deletes every stored simulation run and result. Your live records are not involved and stay exactly as they are." />
    </Panel>
  )
}
