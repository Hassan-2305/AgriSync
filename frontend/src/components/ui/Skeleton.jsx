import { cn } from '../../utils/cn'

/** Pulsing placeholder block; size it with className (h-4 w-24 ...). */
export const Skeleton = ({ className }) => <div aria-hidden className={cn('animate-pulse rounded bg-stone-200/80', className)} />

/** Rows of table-like skeleton lines. */
export const SkeletonRows = ({ rows = 6 }) => (
  <div className="space-y-3 p-4" role="status" aria-label="Loading">
    {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-6 w-full" />)}
  </div>
)
