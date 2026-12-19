import { CalendarClock, Flag, MoreHorizontal, Pencil, Play, ReceiptText, XCircle } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui'
import { availableActions } from './bookingUtils'

export const ACTION_META = {
  schedule: { label: 'Schedule now', icon: CalendarClock },
  edit: { label: 'Edit', icon: Pencil },
  start: { label: 'Start job', icon: Play },
  complete: { label: 'Complete job', icon: Flag },
  invoice: { label: 'View invoice', icon: ReceiptText },
  cancel: { label: 'Cancel booking', icon: XCircle, danger: true },
}

/** The "..." menu on a table row / card. Renders nothing when there is no action (e.g. cancelled). */
export function BookingActionMenu({ booking, isManager, onAction }) {
  const keys = availableActions(booking, isManager)
  if (keys.length === 0) return <span className="block h-10 w-10" aria-hidden />
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex h-10 w-10 items-center justify-center rounded-md text-ink-muted hover:bg-stone-200/70" aria-label={`Actions for ${booking.reference}`}>
        <MoreHorizontal className="h-4 w-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {keys.map((key) => {
          const { label, icon: Icon, danger } = ACTION_META[key]
          return <DropdownMenuItem key={key} danger={danger} icon={<Icon />} onSelect={() => onAction(key, booking)}>{label}</DropdownMenuItem>
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
