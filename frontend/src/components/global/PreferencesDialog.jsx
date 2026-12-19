import { useId } from 'react'
import { Button, Dialog, Select } from '../ui'
import { useAuth } from '../../services/auth'
import { resetPreferences, setPreferences, usePreferences } from '../../hooks/usePreferences'
import { cn } from '../../utils/cn'
import { visiblePages } from './navModel'

export function Segmented({ label, value, onChange, options }) {
  const name = useId()
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-1 rounded-lg border border-stone-200 bg-stone-50 p-1">
      {options.map((o) => (
        <label key={o.value} className={cn('flex min-h-10 cursor-pointer flex-col items-center justify-center rounded-md px-3 py-1.5 text-center text-sm font-semibold transition-colors duration-150 focus-within:ring-2 focus-within:ring-harvest', value === o.value ? 'bg-forest text-white shadow-sm' : 'text-ink-soft hover:bg-white')}>
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="sr-only" />
          {o.label}
        </label>
      ))}
    </div>
  )
}

function Row({ title, help, children }) {
  return (
    <section className="space-y-2">
      <div>
        <h3 className="font-display text-sm font-bold tracking-[-0.01em]">{title}</h3>
        {help && <p className="text-xs text-ink-muted">{help}</p>}
      </div>
      {children}
    </section>
  )
}

/** Every control here changes behaviour immediately (see hooks/usePreferences.js). Stored in this browser only. */
export function PreferencesDialog({ open, onOpenChange }) {
  const { isManager } = useAuth()
  const prefs = usePreferences()
  const pages = visiblePages(isManager)
  const landingId = useId()
  const landing = pages.some((p) => p.to === prefs.landing) ? prefs.landing : '/'
  return (
    <Dialog
      open={open} onOpenChange={onOpenChange} size="sm" title="Preferences" description="Saved on this device only. Changes apply straight away."
      footer={<><Button variant="ghost" onClick={resetPreferences}>Reset to defaults</Button><Button onClick={() => onOpenChange(false)}>Done</Button></>}
    >
      <div className="space-y-6">
        <Row title="Density" help="Compact tightens table rows and spacing so more fits on screen.">
          <Segmented label="Density" value={prefs.density} onChange={(v) => setPreferences({ density: v })} options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]} />
        </Row>
        <Row title="Operator labels" help="In the operator field workspace, which language leads in the two-language labels (the other is shown beneath).">
          <Segmented label="Operator label language" value={prefs.language} onChange={(v) => setPreferences({ language: v })} options={[{ value: 'en', label: 'English first' }, { value: 'hi', label: 'हिन्दी first' }]} />
        </Row>
        <Row title="Motion" help="Your device's reduced-motion setting is always respected. Choose Reduce to switch animations off here too.">
          <Segmented label="Motion" value={prefs.motion} onChange={(v) => setPreferences({ motion: v })} options={[{ value: 'system', label: 'Follow device' }, { value: 'reduce', label: 'Reduce' }]} />
        </Row>
        <Row title="Start page" help="Where you land when you open KrishiFlow (once per browser session).">
          <label htmlFor={landingId} className="sr-only">Start page</label>
          <Select id={landingId} value={landing} onChange={(e) => setPreferences({ landing: e.target.value })} options={pages.map((p) => ({ value: p.to, label: p.label }))} />
        </Row>
      </div>
    </Dialog>
  )
}
