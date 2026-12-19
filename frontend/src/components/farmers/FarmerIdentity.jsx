import { initials } from '../../utils/format'
import { cn } from '../../utils/cn'

/** Avatar with initials + name + phone. */
export function FarmerIdentity({ farmer, size = 'md' }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className={cn('flex shrink-0 items-center justify-center rounded-full bg-forest-100 font-bold text-forest-700', size === 'lg' ? 'h-12 w-12 text-base' : 'h-9 w-9 text-xs')} aria-hidden>
        {initials(farmer.name)}
      </span>
      <div className="min-w-0">
        <p className="truncate font-semibold text-ink">{farmer.name}</p>
        <p className="num truncate text-xs text-ink-muted">{farmer.phone}</p>
      </div>
    </div>
  )
}
