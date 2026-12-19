import { useId } from 'react'
import { cn } from '../utils/cn'

/** KrishiFlow mark: a "K" whose arms are furrow lines flowing to a rising sun. */
export function LogoMark({ className }) {
  const id = useId()
  return (
    <svg viewBox="0 0 32 32" className={cn('h-8 w-8 shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.25)]', className)} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#E7BC76" />
          <stop offset="1" stopColor="#D6A354" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill={`url(#${id}-g)`} />
      <rect x=".5" y=".5" width="31" height="31" rx="7.5" fill="none" stroke="#fff" strokeOpacity=".35" />
      <path d="M10.5 6.5v19" stroke="#173D2D" strokeWidth="2.8" strokeLinecap="round" fill="none" />
      <path d="M10.5 17c4.5 0 7.5-3.4 9.5-8.5" stroke="#173D2D" strokeWidth="2.8" strokeLinecap="round" fill="none" />
      <path d="M10.5 17c4.5 0 7.5 3.4 9.5 8.5" stroke="#173D2D" strokeWidth="2.8" strokeLinecap="round" fill="none" />
      <path d="M24 9.5c1.6 3.6 1.6 9.4 0 13" stroke="#173D2D" strokeOpacity=".55" strokeWidth="1.6" strokeLinecap="round" fill="none" />
    </svg>
  )
}

/** Wordmark lockup. `tone` light = for dark backgrounds, dark = for light ones. Additive: `tagline` shows a small descriptor. */
export function Logo({ collapsed, className, tone = 'light', tagline }) {
  return (
    <div className={cn('flex items-center gap-3', className)}>
      <LogoMark />
      {!collapsed && (
        <span className="flex flex-col leading-none">
          <span className={cn('font-display text-[1.3125rem] font-extrabold tracking-[-0.045em]', tone === 'light' ? 'text-white' : 'text-forest')}>
            Krishi<span className={cn('font-bold', tone === 'light' ? 'text-harvest' : 'text-harvest-500')}>Flow</span>
          </span>
          {tagline && <span className={cn('mt-1 text-[10px] font-semibold uppercase tracking-[0.16em]', tone === 'light' ? 'text-white/55' : 'text-ink-muted')}>{tagline}</span>}
        </span>
      )}
    </div>
  )
}
