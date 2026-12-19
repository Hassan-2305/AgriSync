import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '../../utils/cn'
import { formatDateTime, formatINR, formatNumber } from '../../utils/format'

export const fmtMin = (m) => {
  if (m === null || m === undefined) return '-'
  const n = Math.round(Number(m))
  if (n <= 0) return 'no delay'
  if (n < 60) return `${n} min`
  const h = Math.floor(n / 60)
  const r = n % 60
  if (h < 48) return r ? `${h} h ${r} min` : `${h} h`
  const d = Math.floor(h / 24)
  return `${d} d ${h % 24} h`
}
export const fmtHours = (h) => (h === null || h === undefined ? '-' : `${formatNumber(Number(h).toFixed(1))} h`)
export const dt = (v) => (v ? formatDateTime(v) : '-')

const MONEY = /(billed|collected|outstanding|charges|deposit|refund|owes|revenue|deducted|invoice|invoiced|amount|total_due)/
const NOT_MONEY = /(hours|acres|count|minutes|pct|jobs|farmers)/

export function formatMetric(key, value) {
  if (value === null || value === undefined) return '-'
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  if (typeof value !== 'number') return String(value)
  if (key.endsWith('_pct')) return `${value}%`
  if (key.includes('minutes')) return fmtMin(value)
  if (key.includes('hours')) return `${formatNumber(value)} h`
  if (key.includes('acres')) return `${formatNumber(value)} ac`
  if (MONEY.test(key) && !NOT_MONEY.test(key)) return formatINR(value)
  return formatNumber(value)
}

export const labelOf = (key) => key.replace(/_pct$/, ' %').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())

/** Key/value list. */
export function KV({ rows, className }) {
  return (
    <dl className={cn('grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2', className)}>
      {rows.filter(Boolean).map(([k, v]) => (
        <div key={k} className="flex min-w-0 items-baseline justify-between gap-3 border-b border-stone-200/70 py-1.5">
          <dt className="text-sm text-ink-muted">{k}</dt>
          <dd className="num min-w-0 break-words text-right text-sm font-medium text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Reasons({ items, title }) {
  if (!items?.length) return null
  return (
    <div className="min-w-0">
      {title && <p className="micro-label mb-1">{title}</p>}
      <ul className="space-y-1 text-sm text-ink-soft">
        {items.map((r, i) => <li key={i} className="break-words">{r}</li>)}
      </ul>
    </div>
  )
}

/**
 * Table on desktop, cards on mobile; each row expands to show reasons. columns: [{key,label,render(row),numeric}].
 * expanded(row) returns the detail node (or null when nothing to show).
 */
export function ExpandList({ rows, columns, expanded, rowKey = (r, i) => i, empty = 'Nothing to show.', title }) {
  const [open, setOpen] = useState({})
  if (!rows?.length) return <p className="py-6 text-center text-sm text-ink-muted">{empty}</p>
  const toggle = (k) => setOpen((o) => ({ ...o, [k]: !o[k] }))
  return (
    <>
      <div className="thin-scroll hidden w-full overflow-x-auto md:block">
        <table className="w-full border-collapse text-left text-sm" aria-label={title}>
          <thead className="border-b border-stone-200 bg-stone-50">
            <tr>
              <th className="w-10 px-2 py-3"><span className="sr-only">Details</span></th>
              {columns.map((c) => <th key={c.key} scope="col" className={cn('micro-label whitespace-nowrap px-3 py-3', c.numeric && 'text-right')}>{c.label}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-200/80">
            {rows.map((r, i) => {
              const k = rowKey(r, i)
              const detail = expanded?.(r)
              return (
                <RowPair key={k} detail={detail} open={!!open[k]} cols={columns.length + 1}
                  head={(
                    <tr className="hover:bg-stone-50/80">
                      <td className="px-2 py-2">
                        {detail && (
                          <button type="button" onClick={() => toggle(k)} aria-expanded={!!open[k]} aria-label="Show reasons"
                            className="grid h-10 w-10 place-items-center rounded text-ink-muted hover:bg-stone-100">
                            <ChevronDown className={cn('h-4 w-4 transition-transform duration-150', open[k] && 'rotate-180')} aria-hidden />
                          </button>
                        )}
                      </td>
                      {columns.map((c) => <td key={c.key} className={cn('px-3 py-2.5 align-middle', c.numeric && 'num text-right')}>{c.render ? c.render(r) : r[c.key]}</td>)}
                    </tr>
                  )} />
              )
            })}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-stone-200/80 md:hidden">
        {rows.map((r, i) => {
          const k = rowKey(r, i)
          const detail = expanded?.(r)
          return (
            <li key={k} className="py-3">
              <dl className="space-y-1.5">
                {columns.map((c) => (
                  <div key={c.key} className="flex min-w-0 items-baseline justify-between gap-3 text-sm">
                    <dt className="shrink-0 text-ink-muted">{c.label}</dt>
                    <dd className="min-w-0 break-words text-right">{c.render ? c.render(r) : r[c.key]}</dd>
                  </div>
                ))}
              </dl>
              {detail && (
                <>
                  <button type="button" onClick={() => toggle(k)} aria-expanded={!!open[k]}
                    className="mt-2 inline-flex h-10 items-center gap-1 text-sm font-medium text-forest-700">
                    {open[k] ? 'Hide reasons' : 'Show reasons'}<ChevronDown className={cn('h-4 w-4', open[k] && 'rotate-180')} aria-hidden />
                  </button>
                  {open[k] && <div className="mt-1 rounded bg-stone-50 p-3">{detail}</div>}
                </>
              )}
            </li>
          )
        })}
      </ul>
    </>
  )
}

function RowPair({ head, detail, open, cols }) {
  return (
    <>
      {head}
      {detail && open && <tr><td colSpan={cols} className="bg-stone-50 px-4 py-3">{detail}</td></tr>}
    </>
  )
}
