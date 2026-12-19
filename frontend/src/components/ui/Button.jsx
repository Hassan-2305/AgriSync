import { forwardRef } from 'react'
import { cva } from 'class-variance-authority'
import { Loader2 } from 'lucide-react'
import { cn } from '../../utils/cn'

export const buttonVariants = cva(
  'press inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md font-semibold tracking-[-0.005em] disabled:pointer-events-none disabled:opacity-45 select-none',
  {
    variants: {
      variant: {
        primary: 'bg-forest text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_1px_2px_rgba(23,61,45,0.35)] hover:bg-forest-600 active:bg-forest-800',
        accent: 'bg-harvest text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_1px_2px_rgba(143,101,33,0.35)] hover:bg-harvest-300 active:bg-harvest-500',
        secondary: 'border border-stone-300 bg-white text-ink shadow-sm hover:border-stone-400 hover:bg-stone-50 active:bg-stone-100',
        ghost: 'text-ink-soft hover:bg-stone-200/70 hover:text-ink active:bg-stone-200',
        danger: 'bg-danger text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_1px_2px_rgba(120,40,25,0.4)] hover:bg-[#9a3826] active:bg-[#822f1f]',
        link: 'text-forest-500 underline-offset-4 hover:underline px-0',
      },
      size: {
        sm: 'h-9 px-3 text-xs',
        md: 'h-10 px-4 text-sm',
        lg: 'h-11 px-5 text-sm',
        icon: 'h-10 w-10',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
)

/** <Button variant="primary|accent|secondary|ghost|danger|link" size="sm|md|lg|icon" loading icon={<Icon/>}> */
export const Button = forwardRef(function Button(
  { className, variant, size, loading = false, icon, children, disabled, type = 'button', ...props }, ref,
) {
  return (
    <button ref={ref} type={type} disabled={disabled || loading} className={cn(buttonVariants({ variant, size }), className)} {...props}>
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  )
})
