import { useState } from 'react'
import { Download, Info } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '../ui'
import { downloadCsv } from '../../services/analytics'
import { errorMessage } from '../../utils/errors'
import { cn } from '../../utils/cn'

export const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
export const AXIS = { fontSize: 11, fill: '#5C665F' }
export const PALETTE = ['#173D2D', '#729B50', '#D6A354', '#B4432F', '#4F7A8C', '#8A6E3B', '#A9B8A0', '#6B4E71']

/** Tooltip body shared by all charts. `fmt(value, entry)` formats each value (unit included). */
export function ChartTooltip({ active, payload, label, fmt = (v) => v, title }) {
  if (!active || !payload?.length) return null
  return (
    <div className="min-w-[9rem] max-w-[16rem] rounded-lg border border-stone-200 bg-white px-3 py-2.5 shadow-lg">
      <p className="micro-label mb-1.5">{title ? title(label, payload) : label}</p>
      {payload.filter((p) => p.value !== undefined && p.value !== null).map((p) => (
        <p key={p.dataKey ?? p.name} className="flex items-center justify-between gap-4 text-xs text-ink-soft">
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: p.color || p.fill }} />{p.name}</span>
          <b className="num font-display text-sm text-ink">{fmt(p.value, p)}</b>
        </p>
      ))}
    </div>
  )
}

export function ExportButton({ report, params, label = 'Export CSV' }) {
  const [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true)
    try { await downloadCsv(report, params) } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }
  return <Button variant="secondary" size="sm" loading={busy} onClick={go} icon={<Download className="h-4 w-4" />}>{label}</Button>
}

/** Plain-language notes under a report (method, caveats). Always visible: honesty is not hidden behind a click. */
export function Notes({ items, title = 'How these numbers are made', tone = 'info' }) {
  if (!items?.length) return null
  return (
    <aside className={cn('rounded-md border px-4 py-3 text-xs leading-relaxed', tone === 'warning' ? 'border-warning-border bg-warning-soft/70 text-ink-soft' : 'border-stone-200 bg-stone-50/80 text-ink-soft')}>
      <p className="mb-1.5 flex items-center gap-1.5 font-semibold text-ink"><Info className="h-3.5 w-3.5 text-forest-400" aria-hidden />{title}</p>
      <ul className="list-disc space-y-1 pl-4">{items.map((n, i) => <li key={i}>{n}</li>)}</ul>
    </aside>
  )
}

/** Segmented pill group (e.g. choose a metric). */
export function Segmented({ options, value, onChange, label }) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-full border border-stone-200 bg-stone-100/70 p-1">
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}
          className={cn('h-7 rounded-full px-3 text-xs font-semibold transition-colors duration-150', value === o.value ? 'bg-forest text-white shadow-sm' : 'text-ink-soft hover:bg-white')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export const pctText = (v) => (v === null || v === undefined ? '-' : `${v}%`)
export const hoursText = (v) => (v === null || v === undefined ? '-' : `${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 1 })} h`)
