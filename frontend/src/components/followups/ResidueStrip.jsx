import { Check } from 'lucide-react'
import { cn } from '../../utils/cn'

const STEPS = ['Field preparation', 'Sowing', 'Crop care', 'Harvesting', 'Residue management']

/** The crop-cycle strip. The last two steps are where this workflow lives; counts come from real follow-up rows. */
export function ResidueStrip({ summary }) {
  const note = (i) => {
    if (!summary) return null
    if (i === 3) return `${summary.total} harvests with a follow-up`
    if (i === 4) return `${summary.recommended} to decide - ${summary.confirmed} booked`
    return null
  }
  return (
    <ol className="grid grid-cols-1 gap-2 sm:grid-cols-5" aria-label="Crop cycle">
      {STEPS.map((label, i) => {
        const live = i >= 3
        return (
          <li key={label} className={cn('relative rounded-md border px-3 py-2.5', live ? 'border-harvest/50 bg-harvest/10' : 'border-stone-200 bg-stone-50')}>
            <div className="flex items-center gap-2">
              <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold', live ? 'bg-harvest text-white' : 'bg-stone-300 text-white')}>
                {live ? i + 1 : <Check className="h-3 w-3" aria-hidden />}
              </span>
              <span className={cn('text-sm font-semibold', live ? 'text-ink' : 'text-ink-muted')}>{label}</span>
            </div>
            {note(i) && <p className="num mt-1 pl-7 text-xs text-ink-soft">{note(i)}</p>}
            {i === 3 && <span className="absolute -right-2 top-1/2 z-10 hidden -translate-y-1/2 text-harvest sm:block" aria-hidden>&rarr;</span>}
          </li>
        )
      })}
    </ol>
  )
}
