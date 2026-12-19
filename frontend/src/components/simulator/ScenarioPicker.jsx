import { AlertTriangle, CloudRain, Play, Receipt, Ruler, SprayCan, Users, Wallet, Wrench } from 'lucide-react'
import { Button, Field, Input, Select, Panel } from '../ui'
import { cn } from '../../utils/cn'

const ICONS = { wrench: Wrench, users: Users, 'spray-can': SprayCan, ruler: Ruler, wallet: Wallet, rain: CloudRain, receipt: Receipt }
const iconFor = (s) => (s.key === 'monsoon_surge' ? CloudRain : ICONS[s.icon] || AlertTriangle)

export function ScenarioCards({ scenarios, value, onChange }) {
  return (
    <div role="radiogroup" aria-label="Scenario" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {scenarios.map((s) => {
        const Icon = iconFor(s)
        const active = s.key === value
        return (
          <button key={s.key} type="button" role="radio" aria-checked={active} onClick={() => onChange(s.key)}
            className={cn('min-h-[5.5rem] min-w-0 rounded-md border p-4 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-harvest/50',
              active ? 'border-forest bg-forest-50/70' : 'border-stone-200 bg-white hover:border-stone-400')}>
            <span className="flex items-start gap-3">
              <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded', active ? 'bg-forest text-white' : 'bg-stone-100 text-forest')}>
                <Icon className="h-4 w-4" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="micro-label block">Scenario {s.order}</span>
                <span className="font-display block text-[0.9375rem] font-bold leading-snug">{s.title}</span>
                <span className="mt-0.5 block text-sm text-ink-muted">{s.tagline}</span>
              </span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

export const defaultsFor = (scenario) => Object.fromEntries((scenario?.params || []).map((p) => [p.key, p.default ?? '']))

export function ParamsForm({ scenario, values, onChange, onRun, running }) {
  const set = (k, v) => onChange({ ...values, [k]: v })
  return (
    <Panel title={scenario.title} caption="Controls (all real inputs)">
      <p className="text-sm text-ink-soft">{scenario.summary}</p>
      <p className="mt-2 text-xs text-ink-muted"><span className="font-semibold">Real code run:</span> {scenario.engines.join(' · ')}</p>
      <form className="mt-4" onSubmit={(e) => { e.preventDefault(); onRun() }}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {scenario.params.map((p) => (p.type === 'bool' ? (
            <div key={p.key} className="min-w-0">
              <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm font-medium">
                <input type="checkbox" className="h-5 w-5 shrink-0 accent-forest" checked={!!values[p.key]} onChange={(e) => set(p.key, e.target.checked)} />
                <span>{p.label}</span>
              </label>
              {p.help && <p className="mt-1 text-xs text-ink-muted">{p.help}</p>}
            </div>
          ) : (
            <Field key={p.key} label={p.label} hint={p.help ? p.help : p.min !== undefined && p.min !== null ? `${p.min} to ${p.max}` : undefined}>
              {p.type === 'choice' ? (
                <Select value={values[p.key]} onChange={(e) => set(p.key, e.target.value)} options={p.choices} />
              ) : p.type === 'text' ? (
                <Input value={values[p.key]} onChange={(e) => set(p.key, e.target.value)} maxLength={200} />
              ) : (
                <Input type="number" inputMode="decimal" min={p.min ?? undefined} max={p.max ?? undefined} step={p.type === 'int' ? 1 : 'any'}
                  value={values[p.key]} onChange={(e) => set(p.key, e.target.value)} placeholder={p.default === null ? 'default' : undefined} />
              )}
            </Field>
          )))}
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button type="submit" loading={running} icon={<Play className="h-4 w-4" />}>{running ? 'Running real engines...' : 'Run simulation'}</Button>
          <Button type="button" variant="ghost" onClick={() => onChange(defaultsFor(scenario))} disabled={running}>Reset controls</Button>
          <span className="text-xs text-ink-muted">Runs inside a database transaction that is rolled back. Nothing live is changed.</span>
        </div>
      </form>
    </Panel>
  )
}
