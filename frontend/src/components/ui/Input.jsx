import { forwardRef } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '../../utils/cn'

const control =
  'w-full rounded-md border bg-white px-3 text-sm text-ink placeholder:text-ink-faint transition-colors duration-150 ' +
  'hover:border-stone-400 focus:border-forest focus:outline-none focus:ring-2 focus:ring-harvest/60 disabled:bg-stone-100 disabled:text-ink-muted'

const borderFor = (error) => (error ? 'border-danger' : 'border-stone-300')

export const Input = forwardRef(function Input({ className, error, ...props }, ref) {
  return <input ref={ref} className={cn(control, 'h-10', borderFor(error), className)} {...props} />
})

export const Textarea = forwardRef(function Textarea({ className, error, rows = 3, ...props }, ref) {
  return <textarea ref={ref} rows={rows} className={cn(control, 'py-2', borderFor(error), className)} {...props} />
})

/** Native <select> (best mobile UX). Pass <option> children, or `options=[{value,label}]` + `placeholder`. */
export const Select = forwardRef(function Select({ className, error, options, placeholder, children, ...props }, ref) {
  return (
    <div className="relative">
      <select ref={ref} className={cn(control, 'h-10 appearance-none pr-9', borderFor(error), className)} {...props}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden />
    </div>
  )
})
