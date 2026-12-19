import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button, Dialog, Field, Select, Textarea } from '../ui'
import { confirmFieldConditions } from '../../services/weather'
import { errorMessage } from '../../utils/errors'

/** Manager records what the ground is actually like. A forecast never does this on its own. */
export function ConfirmConditionsDialog({ row, crop, onOpenChange, onSaved }) {
  const [status, setStatus] = useState('ready')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (row) { setStatus('ready'); setNotes('') } }, [row])
  const submit = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      await confirmFieldConditions({ village: row.village.id, status, crop: crop || '', notes })
      toast.success(status === 'ready' ? `${row.village.name} marked ready for dispatch` : `${row.village.name} marked not ready`)
      onSaved()
      onOpenChange(false)
    } catch (err) { toast.error(errorMessage(err)) } finally { setSaving(false) }
  }
  return (
    <Dialog open={!!row} onOpenChange={onOpenChange} size="md" title={row ? `Field conditions: ${row.village.name}` : ''}
      description="Record what you or your field staff have actually seen. Rain figures and forecasts alone never mark fields ready."
      footer={<><Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button form="confirm-conditions" type="submit" loading={saving}>Save confirmation</Button></>}>
      <form id="confirm-conditions" onSubmit={submit} className="space-y-4">
        {row && <p className="rounded-md bg-stone-100 px-3 py-2 text-sm text-ink-muted">Rainfall {Math.round(row.accumulated_mm)} of {Math.round(row.threshold_mm)} mm over {row.rule.accumulation_days} days. {row.sowing_status_reason}</p>}
        <Field label="What are the fields like?">
          <Select value={status} onChange={(e) => setStatus(e.target.value)} options={[
            { value: 'ready', label: 'Fields are ready (tractors can work without getting stuck)' },
            { value: 'not_ready', label: 'Fields are not ready (waterlogged or too wet)' }]} />
        </Field>
        <Field label="Notes (optional)" hint="Who checked, which fields, what you saw."><Textarea value={notes} maxLength={300} onChange={(e) => setNotes(e.target.value)} /></Field>
        <p className="text-xs text-ink-muted">The confirmation applies to the whole village for a limited number of days (set in weather settings) and is recorded with your name and time.</p>
      </form>
    </Dialog>
  )
}
