import { cloneElement, isValidElement, useId } from 'react'
import { cn } from '../../utils/cn'

export function Label({ className, required, children, ...props }) {
  return (
    <label className={cn('mb-1.5 block text-xs font-semibold tracking-[0.01em] text-ink-soft', className)} {...props}>
      {children}
      {required && <span className="ml-0.5 text-danger" aria-hidden>*</span>}
    </label>
  )
}

/**
 * Label + control + hint + error. The child control receives id / aria props automatically.
 *   <Field label="Phone" error={errors.phone} hint="10 digits" required><Input .../></Field>
 */
export function Field({ label, error, hint, required, className, children }) {
  const id = useId()
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined
  const control = isValidElement(children)
    ? cloneElement(children, { id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy, error: !!error })
    : children
  return (
    <div className={className}>
      {label && <Label htmlFor={id} required={required}>{label}</Label>}
      {control}
      {error ? (
        <p id={`${id}-err`} role="alert" className="mt-1.5 text-xs font-medium text-danger">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-ink-muted">{hint}</p>
      ) : null}
    </div>
  )
}
