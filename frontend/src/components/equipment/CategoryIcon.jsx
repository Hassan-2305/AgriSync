import { Cog, Scissors, Sprout, Tractor, Wheat, Wrench } from 'lucide-react'

const ICONS = { tractor: Tractor, rotavator: Cog, seed_drill: Sprout, combine_harvester: Wheat, straw_reaper: Scissors, small_tool: Wrench }

/** Monochrome lucide icon for an equipment category key. */
export function CategoryIcon({ category, className = 'h-4 w-4' }) {
  const Icon = ICONS[category] ?? Tractor
  return <Icon className={className} aria-hidden />
}
