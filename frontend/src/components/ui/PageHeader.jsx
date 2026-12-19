/** <PageHeader title description actions={<Button/>} eyebrow="Operations" /> */
export function PageHeader({ title, description, actions, eyebrow }) {
  return (
    <div className="mb-7 flex flex-col gap-4 border-b border-stone-200/90 pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && (
          <p className="micro-label mb-2 flex items-center gap-2">
            <span className="h-px w-5 bg-harvest" aria-hidden />{eyebrow}
          </p>
        )}
        <h1 className="font-display text-[1.75rem] font-extrabold leading-[1.1] tracking-[-0.035em] sm:text-[2.125rem]">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
