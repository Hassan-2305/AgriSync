import { AlertTriangle } from 'lucide-react'
import { Button } from './Button'

/** <ErrorState message={error} onRetry={reload} /> */
export function ErrorState({ title = 'Could not load this data', message, onRetry }) {
  return (
    <div role="alert" className="flex flex-col items-center px-6 py-12 text-center">
      <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-danger-border bg-danger-soft"><AlertTriangle className="h-5 w-5 text-danger" strokeWidth={1.6} aria-hidden /></span>
      <p className="font-display text-base font-bold">{title}</p>
      {message && <p className="mt-1 max-w-md text-sm text-ink-muted">{message}</p>}
      {onRetry && <Button className="mt-4" variant="secondary" size="sm" onClick={() => onRetry()}>Try again</Button>}
    </div>
  )
}
