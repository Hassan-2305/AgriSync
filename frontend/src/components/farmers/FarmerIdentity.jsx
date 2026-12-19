import { initials } from '../../utils/format'
import { cn } from '../../utils/cn'

// Soft tints (all >= 4.5:1 text on tint). A village always maps to the same tint so neighbours read as a group.
const TINTS = [
  'bg-forest-100 text-forest-700 ring-forest-200',
  'bg-harvest-100 text-harvest-700 ring-harvest-200',
  'bg-info-soft text-info ring-info-border',
  'bg-leaf-100 text-leaf-600 ring-leaf-200',
  'bg-warning-soft text-warning ring-warning-border',
  'bg-stone-200 text-ink-soft ring-stone-300',
  'bg-danger-soft text-danger ring-danger-border',
]

export const villageTint = (village = '') => {
  let h = 0
  for (const ch of String(village)) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return TINTS[h % TINTS.length]
}

/** Monogram tinted by village. */
export function Monogram({ name, village, size = 'md', className }) {
  return (
    <span aria-hidden className={cn('flex shrink-0 items-center justify-center rounded-full font-display font-extrabold ring-1 ring-inset transition-transform duration-150 group-hover/row:scale-105',
      size === 'xl' ? 'h-16 w-16 text-xl' : size === 'lg' ? 'h-12 w-12 text-base' : 'h-9 w-9 text-xs', villageTint(village), className)}>
      {initials(name)}
    </span>
  )
}

/** Avatar with initials + name + phone. */
export function FarmerIdentity({ farmer, size = 'md' }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Monogram name={farmer.name} village={farmer.village_name} size={size} />
      <div className="min-w-0">
        <p className="truncate font-semibold text-ink">{farmer.name}</p>
        <p className="num truncate text-xs text-ink-muted">{farmer.phone}</p>
      </div>
    </div>
  )
}
