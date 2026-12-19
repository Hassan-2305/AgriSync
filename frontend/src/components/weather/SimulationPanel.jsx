import { useState } from 'react'
import { toast } from 'sonner'
import { FlaskConical } from 'lucide-react'
import { Badge, Button, Field, Input, Panel, Select } from '../ui'
import { createSimulation, deleteSimulation, listSimulations } from '../../services/weather'
import { useAsync } from '../../hooks/useAsync'
import { errorMessage } from '../../utils/errors'

/** Demo-only overrides, clearly labelled. They never touch the stored real weather data. */
export function SimulationPanel({ villages, onChanged }) {
  const { data: sims, reload } = useAsync(listSimulations, [])
  const [form, setForm] = useState({ village: '', mm: '112', heavy: '' })
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const active = (sims || []).filter((s) => s.is_active)

  const add = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      await createSimulation({
        village: Number(form.village), label: 'SIMULATED demo override',
        accumulated_mm: form.mm === '' ? null : form.mm, heavy_rain_dates: form.heavy ? form.heavy.split(',').map((s) => s.trim()).filter(Boolean) : [],
      })
      toast.success('Simulation applied - clearly marked SIMULATED')
      reload({ silent: true }); onChanged()
    } catch (err) { toast.error(errorMessage(err)) } finally { setBusy(false) }
  }
  const remove = async (s) => {
    try { await deleteSimulation(s.id); toast.success('Simulation removed'); reload({ silent: true }); onChanged() } catch (err) { toast.error(errorMessage(err)) }
  }

  return (
    <Panel caption="Demo only" title="Weather simulation" action={<Badge tone="info"><FlaskConical className="h-3 w-3" />SIMULATED</Badge>}>
      <p className="mb-3 text-sm text-ink-muted">Pretend a village has had a given rainfall, or that heavy rain is coming, to demonstrate how KrishiFlow responds. Real weather data is never changed; every value affected shows SIMULATED.</p>
      <form onSubmit={add} className="grid gap-3 sm:grid-cols-2">
        <Field label="Village" required>
          <Select value={form.village} onChange={set('village')} placeholder="Choose village" options={villages.map((v) => ({ value: v.village.id, label: v.village.name }))} required />
        </Field>
        <Field label="Simulated accumulated rainfall (mm)"><Input type="number" min="0" step="0.5" value={form.mm} onChange={set('mm')} /></Field>
        <Field label="Simulated heavy-rain dates" hint="Optional, YYYY-MM-DD separated by commas" className="sm:col-span-2"><Input value={form.heavy} onChange={set('heavy')} placeholder="2026-12-21, 2026-12-22" /></Field>
        <div className="sm:col-span-2"><Button type="submit" variant="secondary" loading={busy} disabled={!form.village}>Apply simulation</Button></div>
      </form>
      {active.length > 0 && (
        <ul className="mt-4 divide-y divide-stone-200/80 border-t border-stone-200/80">
          {active.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0"><Badge tone="info" className="mr-2">SIMULATED</Badge>{s.village_name}: {s.accumulated_mm != null ? `${Number(s.accumulated_mm)} mm` : 'no rainfall override'}{s.heavy_rain_dates?.length ? `, heavy rain ${s.heavy_rain_dates.join(', ')}` : ''}</span>
              <Button size="sm" variant="ghost" onClick={() => remove(s)}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
