import { useEffect, useRef, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import { cn } from '../../utils/cn'
import { usePreferences } from '../../hooks/usePreferences'

/** Bilingual label: English first (bold), Hindi underneath. Only used on the essential field actions. */
export function Bi({ en, hi, className, center = true }) {
  const { language } = usePreferences() // 'hi' puts Hindi first (Preferences > Operator labels)
  const first = language === 'hi' && hi ? hi : en
  const second = language === 'hi' && hi ? en : hi
  return (
    <span className={cn('flex flex-col leading-tight', center && 'items-center text-center', className)}>
      <span>{first}</span>
      {second && <span className="text-[0.8em] font-medium opacity-85">{second}</span>}
    </span>
  )
}

const TONES = {
  primary: 'bg-forest text-white active:bg-forest-800 shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]',
  accent: 'bg-harvest text-ink active:bg-harvest-500',
  danger: 'bg-danger text-white active:bg-[#822f1f]',
  light: 'bg-white text-ink border-2 border-stone-300 active:bg-stone-100',
  ghost: 'bg-transparent text-forest underline-offset-4',
}

/** Large, high-contrast touch button (>= 56px tall). */
export function BigButton({ tone = 'primary', loading, disabled, className, children, icon: Icon, ...props }) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      className={cn(
        'press flex min-h-[3.5rem] w-full items-center justify-center gap-2.5 rounded-xl px-4 py-2 font-display text-lg font-extrabold tracking-tight',
        'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-harvest/60 disabled:opacity-45',
        TONES[tone], className,
      )}
      {...props}
    >
      {loading ? <Loader2 className="h-6 w-6 animate-spin" aria-hidden /> : Icon ? <Icon className="h-6 w-6 shrink-0" aria-hidden /> : null}
      {children}
    </button>
  )
}

export function BigInput({ label, hint, error, unit, className, ...props }) {
  return (
    <label className={cn('block', className)}>
      <span className="mb-1.5 block text-base font-bold text-ink">{label}</span>
      <span className="relative block">
        <input
          className={cn('h-14 w-full rounded-xl border-2 bg-white px-4 text-xl font-semibold text-ink placeholder:text-ink-faint',
            'focus:border-forest focus:outline-none focus:ring-4 focus:ring-harvest/50', error ? 'border-danger' : 'border-stone-300')}
          {...props}
        />
        {unit && <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-base font-semibold text-ink-muted">{unit}</span>}
      </span>
      {error ? <span role="alert" className="mt-1 block text-sm font-semibold text-danger">{error}</span>
        : hint ? <span className="mt-1 block text-sm text-ink-muted">{hint}</span> : null}
    </label>
  )
}

/** Bottom sheet for quick forms (fuel, breakdown). Esc / backdrop closes. */
export function BottomSheet({ open, onClose, title, children }) {
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    ref.current?.focus()
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/55 animate-overlay-in" onClick={onClose}>
      <div
        ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-canvas p-5 pb-8 shadow-xl outline-none animate-rise"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 className="font-display text-xl font-extrabold tracking-tight text-ink">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-stone-200 text-ink active:bg-stone-300">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Chip({ active, onClick, children }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={!!active}
      className={cn('min-h-[2.75rem] rounded-full border-2 px-4 text-base font-bold', active ? 'border-forest bg-forest text-white' : 'border-stone-300 bg-white text-ink active:bg-stone-100')}>
      {children}
    </button>
  )
}

/** Ticking clock for timers. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t) }, [ms])
  return now
}

export const pad = (n) => String(Math.floor(n)).padStart(2, '0')
export const clock = (seconds) => `${pad(seconds / 3600)}:${pad((seconds % 3600) / 60)}:${pad(seconds % 60)}`
export const hoursText = (h) => `${Number(h || 0).toFixed(2)} h`

export const mapsUrl = (job) => {
  const f = job.field
  const q = f?.latitude != null && f?.longitude != null ? `${f.latitude},${f.longitude}` : encodeURIComponent(`${f?.village || job.farmer.village}, Indore`)
  return `https://www.google.com/maps/dir/?api=1&destination=${q}`
}
