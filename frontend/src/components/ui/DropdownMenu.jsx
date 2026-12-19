import * as Menu from '@radix-ui/react-dropdown-menu'
import { cn } from '../../utils/cn'

export const DropdownMenu = Menu.Root
export const DropdownMenuTrigger = Menu.Trigger
export const DropdownMenuLabel = ({ className, ...p }) => <Menu.Label className={cn('micro-label px-2.5 py-1.5', className)} {...p} />
export const DropdownMenuSeparator = () => <Menu.Separator className="my-1 h-px bg-stone-200" />

export function DropdownMenuContent({ className, align = 'end', ...props }) {
  return (
    <Menu.Portal>
      <Menu.Content
        align={align} sideOffset={6}
        className={cn('z-50 min-w-[11rem] rounded-lg border border-stone-200 bg-white p-1.5 shadow-lg animate-fade-in', className)}
        {...props}
      />
    </Menu.Portal>
  )
}

/** <DropdownMenuItem onSelect={fn} danger icon={<Icon/>}>Label</DropdownMenuItem> */
export function DropdownMenuItem({ className, danger, icon, children, ...props }) {
  return (
    <Menu.Item
      className={cn(
        'flex h-10 cursor-pointer select-none items-center gap-2.5 rounded px-2.5 text-sm outline-none sm:h-9',
        'transition-colors data-[highlighted]:bg-stone-100', danger ? 'text-danger' : 'text-ink', className,
      )}
      {...props}
    >
      {icon && <span className="text-ink-muted [&>svg]:h-4 [&>svg]:w-4" aria-hidden>{icon}</span>}
      {children}
    </Menu.Item>
  )
}
