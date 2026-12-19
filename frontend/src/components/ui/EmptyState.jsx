import { Furrow } from './Furrow'

/** <EmptyState icon={Icon} title description action={<Button/>} /> */
export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="relative flex flex-col items-center justify-center overflow-hidden px-6 py-14 text-center">
      <Furrow className="text-stone-300/70" lines={9} amplitude={10} />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(closest-side,rgba(255,255,255,0.95),rgba(255,255,255,0))]" aria-hidden />
      <div className="relative">
        {Icon && (
          <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-stone-200 bg-white shadow-md">
            <Icon className="h-5 w-5 text-forest-400" strokeWidth={1.6} aria-hidden />
          </span>
        )}
        <p className="font-display text-base font-bold tracking-[-0.015em] text-ink">{title}</p>
        {description && <p className="mx-auto mt-1 max-w-sm text-sm text-ink-muted">{description}</p>}
        {action && <div className="mt-4">{action}</div>}
      </div>
    </div>
  )
}
