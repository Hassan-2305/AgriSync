import { cn } from '../../utils/cn'

/** Shimmering placeholder block; size it with className (h-4 w-24 ...). */
export const Skeleton = ({ className }) => <div aria-hidden className={cn('skeleton rounded bg-stone-200/70', className)} />

/** Rows of table-like skeleton lines. */
export const SkeletonRows = ({ rows = 6 }) => (
  <div className="space-y-3 p-4" role="status" aria-label="Loading">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="flex items-center gap-4">
        <Skeleton className="h-4 w-20 shrink-0" />
        <Skeleton className="h-4 flex-1" />
        <Skeleton className="hidden h-4 w-24 shrink-0 sm:block" />
        <Skeleton className="h-5 w-16 shrink-0 rounded-full" />
      </div>
    ))}
  </div>
)
