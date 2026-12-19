import { cn } from '../utils/cn'

/** KrishiFlow mark: a "K" whose arms are furrow lines flowing to a rising sun. */
export function LogoMark({ className }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('h-8 w-8 shrink-0', className)} aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#D6A354" />
      <path d="M10.5 6.5v19" stroke="#173D2D" strokeWidth="2.8" strokeLinecap="round" fill="none" />
      <path d="M10.5 17c4.5 0 7.5-3.4 9.5-8.5" stroke="#173D2D" strokeWidth="2.8" strokeLinecap="round" fill="none" />
      <path d="M10.5 17c4.5 0 7.5 3.4 9.5 8.5" stroke="#173D2D" strokeWidth="2.8" strokeLinecap="round" fill="none" />
      <path d="M24 9.5c1.6 3.6 1.6 9.4 0 13" stroke="#173D2D" strokeOpacity=".55" strokeWidth="1.6" strokeLinecap="round" fill="none" />
    </svg>
  )
}

export function Logo({ collapsed, className, tone = 'light' }) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <LogoMark />
      {!collapsed && (
        <span className={cn('font-display text-xl font-extrabold tracking-tight', tone === 'light' ? 'text-white' : 'text-forest')}>
          Krishi<span className="text-harvest">Flow</span>
        </span>
      )}
    </div>
  )
}
