import { cva } from 'class-variance-authority'
import { cn } from '../../utils/cn'
import { BOOKING_STATUS, INVOICE_STATUS, EQUIPMENT_STATUS } from '../../utils/constants'

const badge = cva('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold leading-5 tracking-[-0.003em] ring-1 ring-inset', {
  variants: {
    tone: {
      neutral: 'bg-stone-100 text-ink-soft ring-stone-300',
      brand: 'bg-forest-50 text-forest-700 ring-forest-200',
      success: 'bg-success-soft text-success ring-success-border',
      warning: 'bg-warning-soft text-warning ring-warning-border',
      danger: 'bg-danger-soft text-danger ring-danger-border',
      info: 'bg-info-soft text-info ring-info-border',
    },
  },
  defaultVariants: { tone: 'neutral' },
})

const dot = { neutral: 'bg-stone-500', brand: 'bg-forest-400', success: 'bg-success', warning: 'bg-harvest-500', danger: 'bg-danger', info: 'bg-info' }

/** <Badge tone="success|warning|danger|info|brand|neutral" dot>Text</Badge> */
export function Badge({ tone = 'neutral', dot: showDot, className, children }) {
  return (
    <span className={cn(badge({ tone }), className)}>
      {showDot && <span className={cn('h-1.5 w-1.5 rounded-full shadow-[0_0_0_2px_rgba(255,255,255,0.7)]', dot[tone])} aria-hidden />}
      {children}
    </span>
  )
}

const MAPS = { booking: BOOKING_STATUS, invoice: INVOICE_STATUS, equipment: EQUIPMENT_STATUS }

/** <StatusBadge kind="booking|invoice|equipment" status="pending" /> - label/colour come from utils/constants.js */
export function StatusBadge({ kind = 'booking', status, className }) {
  const meta = MAPS[kind]?.[status] ?? { label: status, tone: 'neutral' }
  return <Badge tone={meta.tone} dot className={className}>{meta.label}</Badge>
}
