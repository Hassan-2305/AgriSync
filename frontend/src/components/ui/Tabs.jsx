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
              '-mb-px flex h-11 shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3.5 text-sm font-semibold tracking-[-0.005em] transition-colors duration-150',
              active ? 'border-harvest text-ink' : 'border-transparent text-ink-muted hover:border-stone-300 hover:text-ink',
            )}
          >
            {t.label}
            {t.count !== undefined && <span className="num rounded-full bg-stone-200/80 px-1.5 text-[11px] font-bold leading-5 text-ink-soft">{t.count}</span>}
          </button>
        )
      })}
    </div>
  )
}
