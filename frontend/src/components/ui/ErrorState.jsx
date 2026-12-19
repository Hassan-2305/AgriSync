import { AlertTriangle } from 'lucide-react'
import { Button } from './Button'

/** <ErrorState message={error} onRetry={reload} /> */
export function ErrorState({ title = 'Could not load this data', message, onRetry }) {
  return (
    <div role="alert" className="flex flex-col items-center px-6 py-12 text-center">
      <AlertTriangle className="mb-3 h-7 w-7 text-danger" strokeWidth={1.5} aria-hidden />
      <p className="font-display text-base font-bold">{title}</p>
      {message && <p className="mt-1 max-w-md text-sm text-ink-muted">{message}</p>}
      {onRetry && <Button className="mt-4" variant="secondary" size="sm" onClick={() => onRetry()}>Try again</Button>}
    </div>
  )
}
