import { useId } from 'react'
import { cn } from '../../utils/cn'

/**
 * Signature motif: thin parallel contour lines like ploughed furrows. SVG only.
 * <Furrow className="text-leaf/30" lines={14} />  (colour comes from currentColor)
 */
export function Furrow({ className, lines = 12, amplitude = 18 }) {
  const id = useId()
  const gap = 100 / lines
  return (
    <svg className={cn('pointer-events-none absolute inset-0 h-full w-full', className)} viewBox="0 0 400 100" preserveAspectRatio="none" aria-hidden="true">
      <defs><clipPath id={id}><rect width="400" height="100" /></clipPath></defs>
      <g clipPath={`url(#${id})`} fill="none" stroke="currentColor" strokeWidth="0.5" vectorEffect="non-scaling-stroke">
        {Array.from({ length: lines + 3 }, (_, i) => {
          const y = i * gap - gap
          return <path key={i} vectorEffect="non-scaling-stroke" d={`M-10 ${y + amplitude} C 90 ${y - amplitude}, 200 ${y + amplitude * 1.6}, 300 ${y} S 380 ${y + amplitude}, 420 ${y - 4}`} />
        })}
      </g>
    </svg>
  )
}
