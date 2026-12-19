import { cn } from '../../utils/cn'

/** Bordered white surface (the standard container). <Panel title="..." action={...} flush>body</Panel> (flush = no body padding, for tables) */
export function Panel({ title, caption, action, flush, className, children }) {
  return (
    <section className={cn('rounded-md border border-stone-200 bg-white shadow-sm', className)}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 border-b border-stone-200/80 px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            {caption && <p className="micro-label">{caption}</p>}
            {title && <h2 className="font-display text-[0.9375rem] font-bold leading-snug tracking-[-0.015em]">{title}</h2>}
          </div>
          {action}
        </header>
      )}
      <div className={flush ? '' : 'p-4 sm:p-5'}>{children}</div>
    </section>
  )
}
