import { Check } from 'lucide-react'
import { formatINR } from '../../utils/format'
import { cn } from '../../utils/cn'

/** Outstanding balance as a severity pill: settled / owes / owes a lot (>= Rs 5,000). */
export const duesLevel = (v) => (v >= 5000 ? 'high' : v > 0 ? 'some' : 'none')

export function DuesPill({ value, className }) {
  const level = duesLevel(Number(value) || 0)
  if (level === 'none') {
    return <span className={cn('inline-flex items-center gap-1 text-xs font-medium text-ink-muted', className)}><Check className="h-3.5 w-3.5 text-leaf-500" aria-hidden />Settled</span>
  }
  return (
    <span className={cn('num inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ring-inset',
      level === 'high' ? 'bg-danger-soft text-danger ring-danger-border' : 'bg-warning-soft text-warning ring-warning-border', className)}>
      <span className={cn('h-1.5 w-1.5 rounded-full', level === 'high' ? 'bg-danger' : 'bg-harvest-500')} aria-hidden />
      {formatINR(value)}
    </span>
  )
}
