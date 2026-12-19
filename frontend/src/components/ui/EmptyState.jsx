import { Furrow } from './Furrow'

/** <EmptyState icon={Icon} title description action={<Button/>} /> */
export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="relative flex flex-col items-center justify-center overflow-hidden px-6 py-14 text-center">
      <Furrow className="text-stone-300/60" lines={8} amplitude={10} />
      <div className="relative">
        {Icon && <Icon className="mx-auto mb-3 h-7 w-7 text-ink-faint" strokeWidth={1.5} aria-hidden />}
        <p className="font-display text-base font-bold text-ink">{title}</p>
        {description && <p className="mx-auto mt-1 max-w-sm text-sm text-ink-muted">{description}</p>}
        {action && <div className="mt-4">{action}</div>}
      </div>
    </div>
  )
}
