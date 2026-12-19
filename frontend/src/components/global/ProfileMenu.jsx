import { Command, LogOut, SlidersHorizontal } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui'
import { useAuth } from '../../services/auth'
import { initials } from '../../utils/format'

export function ProfileMenu({ onOpenPreferences, onOpenSearch }) {
  const { user, logout } = useAuth()
  const name = user?.full_name || user?.username
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex h-10 items-center gap-2.5 rounded-full border border-transparent py-1 pl-1 pr-1 transition-colors duration-150 hover:border-stone-200 hover:bg-white/70 data-[state=open]:border-stone-200 data-[state=open]:bg-white lg:pr-3" aria-label={`Account menu for ${name}`}>
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-forest-500 to-forest-700 text-xs font-bold text-white ring-2 ring-white">{initials(name)}</span>
        <span className="hidden min-w-0 text-left leading-tight lg:block">
          <span className="block max-w-[10rem] truncate text-sm font-semibold">{name}</span>
          <span className="block text-[11px] capitalize text-ink-muted">{user?.role}</span>
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64">
        <div className="px-2.5 py-2">
          <p className="text-sm font-semibold">{name}</p>
          <p className="text-xs capitalize text-ink-muted">{user?.role} &middot; @{user?.username}</p>
          {user?.email && <p className="truncate text-xs text-ink-muted">{user.email}</p>}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem icon={<Command />} onSelect={onOpenSearch}>Search &amp; commands</DropdownMenuItem>
        <DropdownMenuItem icon={<SlidersHorizontal />} onSelect={onOpenPreferences}>Preferences</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem icon={<LogOut />} danger onSelect={logout}>Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
