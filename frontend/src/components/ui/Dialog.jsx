import * as RadixDialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { cn } from '../../utils/cn'

const sizes = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }

/**
 * Modal dialog (radix: focus trap, Esc to close, aria wiring).
 * <Dialog open onOpenChange={setOpen} title="Add farmer" description="..." size="sm|md|lg|xl" footer={<Buttons/>}>body</Dialog>
 */
export function Dialog({ open, onOpenChange, title, description, size = 'md', footer, children }) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-50 bg-forest-900/55 backdrop-blur-[2px] animate-overlay-in" />
        <RadixDialog.Content
          className={cn(
            'fixed left-1/2 top-1/2 z-50 flex max-h-[92dvh] w-[calc(100vw-1.5rem)] -translate-x-1/2 -translate-y-1/2 flex-col',
            'rounded-lg border border-stone-200 bg-white shadow-xl animate-dialog-in', sizes[size],
          )}
        >
          <header className="flex items-start justify-between gap-4 border-b border-stone-200 px-5 py-4">
            <div>
              <RadixDialog.Title className="font-display text-lg font-bold tracking-[-0.02em] text-ink">{title}</RadixDialog.Title>
              {description ? (
                <RadixDialog.Description className="mt-0.5 text-sm text-ink-muted">{description}</RadixDialog.Description>
              ) : (
                <RadixDialog.Description className="sr-only">{title}</RadixDialog.Description>
              )}
            </div>
            <RadixDialog.Close aria-label="Close" className="-mr-2 -mt-1 flex h-10 w-10 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-stone-100 hover:text-ink">
              <X className="h-4 w-4" />
            </RadixDialog.Close>
          </header>
          <div className="thin-scroll flex-1 overflow-y-auto px-5 py-5">{children}</div>
          {footer && <footer className="flex flex-col-reverse gap-2 border-t border-stone-200 bg-stone-50/80 px-5 py-3.5 sm:flex-row sm:justify-end">{footer}</footer>}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  )
}
