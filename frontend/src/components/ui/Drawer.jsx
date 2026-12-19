import * as RadixDialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { cn } from '../../utils/cn'

const widths = { md: 'sm:max-w-md', lg: 'sm:max-w-xl', xl: 'sm:max-w-3xl' }

/** Right slide-over built on radix dialog. <Drawer open onOpenChange title description width="md|lg|xl" actions={<Button/>}>body</Drawer> */
export function Drawer({ open, onOpenChange, title, description, width = 'lg', actions, children }) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-50 bg-forest-900/45 backdrop-blur-[2px] animate-overlay-in" />
        <RadixDialog.Content
          className={cn('fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-stone-200 bg-canvas shadow-xl animate-slide-in-right', widths[width])}
        >
          <header className="flex items-start justify-between gap-3 border-b border-stone-200 bg-white px-5 py-4">
            <div className="min-w-0">
              <RadixDialog.Title className="truncate font-display text-lg font-bold tracking-[-0.02em]">{title}</RadixDialog.Title>
              <RadixDialog.Description className={description ? 'mt-0.5 text-sm text-ink-muted' : 'sr-only'}>{description || title}</RadixDialog.Description>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {actions}
              <RadixDialog.Close aria-label="Close panel" className="flex h-10 w-10 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-stone-100 hover:text-ink">
                <X className="h-4 w-4" />
              </RadixDialog.Close>
            </div>
          </header>
          <div className="thin-scroll flex-1 overflow-y-auto">{children}</div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  )
}
