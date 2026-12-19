import { KpiStat } from '../ui'

/** Compact secondary metrics separated by hairlines (deliberately not a grid of identical cards). */
export function SecondaryMetrics({ totals }) {
  const items = [
    { label: 'Farmers served', value: totals.farmers },
    { label: 'Fleet size', value: totals.fleet, hint: `${totals.equipment_in_use} in use right now` },
    { label: 'Machines free now', value: totals.equipment_available, tone: totals.equipment_available === 0 ? 'danger' : undefined, hint: totals.fleet ? `${Math.round((totals.equipment_available / totals.fleet) * 100)}% of fleet` : undefined },
    { label: 'Cancelled', value: totals.cancelled },
  ]
  return (
    <dl className="grid h-full grid-cols-2 rounded-lg border border-stone-200 bg-white shadow-sm [&>div]:flex [&>div]:flex-col [&>div]:justify-center [&>div]:p-5 [&>div:nth-child(n+3)]:border-t [&>div:nth-child(even)]:border-l [&>div]:border-stone-200/80">
      {items.map((m) => <div key={m.label}><KpiStat {...m} className="min-w-0" /></div>)}
    </dl>
  )
}
