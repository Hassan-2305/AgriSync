import { Droplets, SprayCan, Wrench } from 'lucide-react'

/** display_status -> label + colours (the board uses the left strip + chip). */
export const TOOL_STATUS = {
  available: { label: 'Available', tone: 'success', strip: 'bg-leaf-400', chip: 'bg-leaf-50 text-leaf-600' },
  reserved: { label: 'Reserved', tone: 'info', strip: 'bg-info', chip: 'bg-info-soft text-info' },
  checked_out: { label: 'With farmer', tone: 'brand', strip: 'bg-forest-500', chip: 'bg-forest-50 text-forest-700' },
  overdue: { label: 'Overdue', tone: 'danger', strip: 'bg-danger', chip: 'bg-danger-soft text-danger' },
  damaged: { label: 'Damaged', tone: 'warning', strip: 'bg-harvest-400', chip: 'bg-warning-soft text-warning' },
  under_repair: { label: 'Under repair', tone: 'warning', strip: 'bg-harvest-500', chip: 'bg-warning-soft text-warning' },
  lost: { label: 'Lost / written off', tone: 'neutral', strip: 'bg-stone-400', chip: 'bg-stone-100 text-ink-soft' },
}

export const RENTAL_STATUS = {
  open: { label: 'Out with farmer', tone: 'brand' },
  returned: { label: 'Returned - to settle', tone: 'warning' },
  settled: { label: 'Settled', tone: 'success' },
  written_off: { label: 'Written off', tone: 'neutral' },
  unreachable: { label: 'Unreachable', tone: 'danger' },
}

export const KIND_ICON = { sprayer: SprayCan, pump: Droplets, other: Wrench }

export const CONDITIONS = [
  { value: 'good', label: 'Good' },
  { value: 'fair', label: 'Worn' },
  { value: 'damaged', label: 'Damaged' },
]

export const dayWord = (n) => `${n} day${n === 1 ? '' : 's'}`
