import { cn } from '../../utils/cn'
import { Skeleton } from './Skeleton'

/** Compact metric: micro-label, big Manrope number, optional hint. <KpiStat label value hint tone loading size="md|lg" /> */
export function KpiStat({ label, value, hint, tone, loading, size = 'md', className }) {
  const toneClass = { danger: 'text-danger', warning: 'text-warning', success: 'text-success' }[tone]
  return (
    <div className={className}>
      <p className="micro-label">{label}</p>
      {loading ? <Skeleton className="mt-2 h-8 w-20" /> : (
        <p className={cn('font-kpi mt-1 leading-none', size === 'lg' ? 'text-display-lg' : 'text-[1.75rem]', toneClass)}>{value}</p>
      )}
      {hint && <p className="mt-2 text-xs text-ink-muted">{hint}</p>}
    </div>
  )
}
