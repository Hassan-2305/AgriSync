import { Fragment } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { cn } from '../../utils/cn'
import { useRouteMeta } from './useRouteMeta'

/** "KrishiFlow / Fleet & people / Farmers / Ramesh Patidar" - derived from the route; the farmer detail shows the farmer's name. */
export function Breadcrumbs() {
  const { crumbs } = useRouteMeta()
  if (crumbs.length < 2) return null
  return (
    <nav aria-label="Breadcrumb" className="border-b border-stone-200/70 bg-canvas/70 px-3 sm:px-6">
      <ol className="mx-auto flex h-9 max-w-[1440px] items-center gap-1.5 overflow-hidden whitespace-nowrap text-xs text-ink-muted">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1
          // On phones keep only the last two crumbs so the trail never overflows.
          const hideOnPhone = i < crumbs.length - 2
          return (
            <Fragment key={`${i}-${c.label}`}>
              <li className={cn('flex min-w-0 items-center gap-1.5', hideOnPhone && 'hidden sm:flex', last && 'min-w-0 shrink')}>
                {i > 0 && <ChevronRight className="h-3 w-3 shrink-0 text-ink-faint" aria-hidden />}
                {c.to && !last ? (
                  <Link to={c.to} className="rounded px-0.5 transition-colors hover:text-ink hover:underline">{c.label}</Link>
                ) : (
                  <span className={cn('truncate', last && 'font-semibold text-ink')} aria-current={last ? 'page' : undefined}>{c.label}</span>
                )}
              </li>
            </Fragment>
          )
        })}
      </ol>
    </nav>
  )
}
