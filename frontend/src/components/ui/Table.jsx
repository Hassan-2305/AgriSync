import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react'
import { cn } from '../../utils/cn'

/** Horizontally scrollable table wrapper with a hairline border. Use inside a Panel or on its own. */
export function Table({ className, children }) {
  return (
    <div className="thin-scroll w-full overflow-x-auto">
      <table className={cn('w-full border-collapse text-left text-sm', className)}>{children}</table>
    </div>
  )
}
export const THead = ({ children }) => <thead className="sticky top-0 z-[1] border-b border-stone-200 bg-stone-50/95 backdrop-blur-sm">{children}</thead>
export const TBody = ({ children }) => <tbody className="divide-y divide-stone-200/80">{children}</tbody>

export const Tr = ({ className, onClick, ...p }) => (
  <tr
    className={cn('transition-colors duration-150 hover:bg-stone-50/90', onClick && 'cursor-pointer hover:bg-forest-50/60 focus-within:bg-forest-50/60', className)}
    onClick={onClick} {...p}
  />
)

/** Header cell. For sorting pass sortKey + sort={{key, dir:'asc'|'desc'}} + onSort(key). */
export function Th({ className, children, sortKey, sort, onSort, align = 'left' }) {
  const active = sortKey && sort?.key === sortKey
  const cell = cn('micro-label whitespace-nowrap px-4 py-3', align === 'right' && 'text-right', className)
  if (!sortKey) return <th scope="col" className={cell}>{children}</th>
  const Icon = !active ? ChevronsUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown
  return (
    <th scope="col" className={cell} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => onSort(sortKey)} className={cn('inline-flex items-center gap-1 uppercase tracking-[inherit] hover:text-ink', align === 'right' && 'flex-row-reverse')}>
        {children}<Icon className={cn('h-3 w-3', active ? 'text-ink' : 'text-ink-faint')} aria-hidden />
      </button>
    </th>
  )
}

export const Td = ({ className, align = 'left', numeric, ...p }) => (
  <td className={cn('px-4 py-3 align-middle', (align === 'right' || numeric) && 'num text-right', className)} {...p} />
)
