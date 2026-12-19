import { PackageX } from 'lucide-react'

/** "Repair delayed: waiting for part X" - one row per active work order that is short of a part. Real data from /fleet/health/. */
export function RepairDelayedBanner({ banners, onOpenParts }) {
  if (!banners?.length) return null
  return (
    <div role="alert" className="rounded-md border border-warning-border bg-warning-soft p-4">
      <div className="flex items-start gap-3">
        <PackageX className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-display text-sm font-bold text-ink">Repair delayed: waiting for spare parts</p>
          <ul className="mt-1.5 space-y-1 text-sm text-ink-soft">
            {banners.map((b) => (
              <li key={`${b.order_id}-${b.part_id}`}>
                <b className="text-ink">{b.equipment}</b> ({b.order_reference}) is waiting for <b className="text-ink">{b.part}</b>
                <span className="num"> - need {b.required}, {b.in_stock} in stock, short by {b.short}.</span>
              </li>
            ))}
          </ul>
          {onOpenParts && <button type="button" onClick={onOpenParts} className="mt-2 text-sm font-semibold text-forest-700 underline underline-offset-2 hover:text-forest-900">Open spare parts to add stock</button>}
        </div>
      </div>
    </div>
  )
}
