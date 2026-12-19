import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input } from '../ui'
import { updateWeatherRule, updateWeatherSettings } from '../../services/weather'
import { errorMessage } from '../../utils/errors'

/** Business rules for the rainfall engine. Defaults are configurable demo values, not universal agronomic advice. */
export function RuleSettingsDialog({ open, onOpenChange, rule, setting, onSaved }) {
  const [form, setForm] = useState(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (open) setForm({
      threshold: rule?.rainfall_threshold_mm ?? 100, days: rule?.accumulation_days ?? 7, heavy: setting?.heavy_rain_mm ?? 25,
      valid: setting?.readiness_valid_days ?? 3, restrictions: !!setting?.restrictions_enabled,
    })
  }, [open, rule, setting])
  if (!form) return null
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const submit = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      if (rule) await updateWeatherRule(rule.id, { rainfall_threshold_mm: form.threshold, accumulation_days: Number(form.days) })
      await updateWeatherSettings({ heavy_rain_mm: form.heavy, readiness_valid_days: Number(form.valid), restrictions_enabled: form.restrictions })
      toast.success('Weather rules saved')
      onSaved(); onOpenChange(false)
    } catch (err) { toast.error(errorMessage(err)) } finally { setSaving(false) }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="md" title="Weather rules" description="Business settings used by the sowing-window engine and the scheduler. They are not universal agricultural advice."
      footer={<><Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="rule-form" loading={saving}>Save rules</Button></>}>
      <form id="rule-form" onSubmit={submit} className="space-y-4">
        {rule ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={`${rule.crop}: rainfall threshold (mm)`} required><Input type="number" min="1" step="0.5" value={form.threshold} onChange={set('threshold')} /></Field>
            <Field label="Accumulation window (days)" required><Input type="number" min="1" max="30" value={form.days} onChange={set('days')} /></Field>
          </div>
        ) : <p className="text-sm text-ink-muted">No crop rule exists yet. Run the weather seed or add one in the admin.</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Heavy-rain day (mm forecast)" hint="At or above this a day counts as heavy rain." required><Input type="number" min="1" step="0.5" value={form.heavy} onChange={set('heavy')} /></Field>
          <Field label="Confirmation valid for (days)" required><Input type="number" min="1" max="14" value={form.valid} onChange={set('valid')} /></Field>
        </div>
        <label className="flex items-start gap-3 rounded-md border border-stone-200 bg-stone-50 p-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-forest" checked={form.restrictions} onChange={set('restrictions')} />
          <span><span className="font-semibold">Let the scheduler avoid heavy-rain days</span><br /><span className="text-ink-muted">When on, auto-scheduling skips dates with heavy forecast rain and villages you marked not ready. Off by default.</span></span>
        </label>
      </form>
    </Dialog>
  )
}
