import { Toaster as Sonner } from 'sonner'

/** Mount once (App.jsx). Use `import { toast } from 'sonner'` anywhere: toast.success('Saved'), toast.error(msg). */
export function Toaster() {
  return (
    <Sonner
      position="top-right" closeButton
      toastOptions={{ classNames: { toast: '!rounded-md !border !border-stone-200 !font-sans !text-sm', title: '!font-semibold' } }}
    />
  )
}
