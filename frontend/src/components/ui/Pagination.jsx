import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from './Button'

/** Server-side pagination footer. <Pagination page count pageSize onPageChange /> (count = total rows). */
export function Pagination({ page, count, pageSize = 20, onPageChange }) {
  const pages = Math.max(1, Math.ceil(count / pageSize))
  if (count === 0) return null
  const from = (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, count)
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-3 border-t border-stone-200 bg-stone-50/60 px-4 py-2.5">
      <p className="num text-xs text-ink-muted">Showing <b className="text-ink">{from}-{to}</b> of <b className="text-ink">{count}</b></p>
      <div className="flex items-center gap-2">
        <span className="num text-xs text-ink-muted">Page {page} / {pages}</span>
        <Button variant="secondary" size="icon" className="h-9 w-9" aria-label="Previous page" disabled={page <= 1} onClick={() => onPageChange(page - 1)}><ChevronLeft className="h-4 w-4" /></Button>
        <Button variant="secondary" size="icon" className="h-9 w-9" aria-label="Next page" disabled={page >= pages} onClick={() => onPageChange(page + 1)}><ChevronRight className="h-4 w-4" /></Button>
      </div>
    </nav>
  )
}
