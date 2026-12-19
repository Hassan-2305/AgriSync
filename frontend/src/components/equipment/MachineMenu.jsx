import { Eye, MoreHorizontal, Pencil, Wrench } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui'
import { maintenanceActions } from './equipmentUtils'

/** "..." menu for one machine: view, edit and the quick maintenance actions (manager only for the last two). */
export function MachineMenu({ equipment, isManager, onView, onEdit, onChangeStatus }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex h-10 w-10 items-center justify-center rounded-md text-ink-muted hover:bg-stone-200/70" aria-label={`Actions for ${equipment.code}`}>
        <MoreHorizontal className="h-4 w-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem icon={<Eye />} onSelect={() => onView(equipment)}>View details</DropdownMenuItem>
        {isManager && <DropdownMenuItem icon={<Pencil />} onSelect={() => onEdit(equipment)}>Edit</DropdownMenuItem>}
        {isManager && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Maintenance</DropdownMenuLabel>
            {maintenanceActions(equipment).map((a) => (
              <DropdownMenuItem key={a.status} icon={<Wrench />} onSelect={() => onChangeStatus(equipment, a.status)}>{a.label}</DropdownMenuItem>
            ))}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
