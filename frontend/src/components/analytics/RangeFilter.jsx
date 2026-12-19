import { useState } from 'react'
import { cn } from '../../utils/cn'
import { Button, Input } from '../ui'

export const PRESETS = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'season', label: 'Current season' },
]
export const LAST12 = { value: 'last12', label: 'Last 12 months' }

/**
 * Controlled date-range filter. value = { range, start?, end? }. The server resolves presets (and the season months), so the
 * label under the control always comes from the response (`data.range.label`) via the `resolved` prop.
 */
export function RangeFilter({ value, onChange, resolved, includeLast12 = false, className }) {
  const [draft, setDraft] = useState({ start: value.start || '', end: value.end || '' })
  const presets = includeLast12 ? [...PRESETS, LAST12] : PRESETS
  const customReady = draft.start && draft.end && draft.start <= draft.end
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <div role="group" aria-label="Date range" className="flex flex-wrap items-center gap-1 rounded-full border border-stone-200 bg-white p-1 shadow-sm">
        {[...presets, { value: 'custom', label: 'Custom' }].map((p) => (
          <button key={p.value} type="button" aria-pressed={value.range === p.value}
            onClick={() => (p.value === 'custom' ? onChange({ range: 'custom', start: draft.start, end: draft.end }) : onChange({ range: p.value }))}
            className={cn('h-8 rounded-full px-3.5 text-[13px] font-semibold transition-colors duration-150',
              value.range === p.value ? 'bg-forest text-white shadow-sm' : 'text-ink-soft hover:bg-stone-100')}>
            {p.label}
          </button>
        ))}
      </div>
      {value.range === 'custom' && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (customReady) onChange({ range: 'custom', ...draft }) }}>
          <label className="text-xs font-semibold text-ink-soft">From<Input type="date" className="mt-1 h-9 w-40" value={draft.start} max={draft.end || undefined} onChange={(e) => setDraft((d) => ({ ...d, start: e.target.value }))} /></label>
          <label className="text-xs font-semibold text-ink-soft">To<Input type="date" className="mt-1 h-9 w-40" value={draft.end} min={draft.start || undefined} onChange={(e) => setDraft((d) => ({ ...d, end: e.target.value }))} /></label>
          <Button type="submit" size="sm" disabled={!customReady}>Apply</Button>
          {draft.start && draft.end && draft.start > draft.end && <span role="alert" className="pb-2 text-xs text-danger">Start must be on or before the end date.</span>}
        </form>
      )}
      {resolved && <p className="px-1 text-xs text-ink-muted">Showing <b className="text-ink-soft">{resolved.label}</b> ({resolved.start} to {resolved.end}, {resolved.days} day{resolved.days === 1 ? '' : 's'})</p>}
    </div>
  )
}

/** Query params for an API call from a RangeFilter value. A half-filled custom range falls back to month. */
export const toParams = (v) => (v.range === 'custom' ? (v.start && v.end ? { range: 'custom', start: v.start, end: v.end } : { range: 'month' }) : { range: v.range })
