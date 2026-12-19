import { cn } from '../../utils/cn'

/**
 * Underline tabs (controlled). tabs = [{ value, label, count? }]
 * <Tabs tabs={tabs} value={tab} onChange={setTab} />  then render the panel yourself.
 */
export function Tabs({ tabs, value, onChange, className }) {
  return (
    <div role="tablist" className={cn('flex gap-1 border-b border-stone-200', className)}>
      {tabs.map((t) => {
        const active = t.value === value
        return (
          <button
            key={t.value} role="tab" aria-selected={active} type="button" onClick={() => onChange(t.value)}
            className={cn(
              '-mb-px flex h-10 items-center gap-2 border-b-2 px-3 text-sm font-semibold transition-colors',
              active ? 'border-harvest text-ink' : 'border-transparent text-ink-muted hover:text-ink',
            )}
          >
            {t.label}
            {t.count !== undefined && <span className="num rounded bg-stone-200 px-1.5 text-xs text-ink-soft">{t.count}</span>}
          </button>
        )
      })}
    </div>
  )
}
