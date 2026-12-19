import { cn } from '../../utils/cn'

/** Bordered white surface (the standard container). <Panel title="..." action={...} flush>body</Panel> (flush = no body padding, for tables) */
export function Panel({ title, caption, action, flush, className, children }) {
  return (
    <section className={cn('rounded-md border border-stone-200 bg-white', className)}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 border-b border-stone-200 px-4 py-3">
          <div>
            {caption && <p className="micro-label">{caption}</p>}
            {title && <h2 className="font-display text-sm font-bold">{title}</h2>}
          </div>
          {action}
        </header>
      )}
      <div className={flush ? '' : 'p-4'}>{children}</div>
    </section>
  )
}
