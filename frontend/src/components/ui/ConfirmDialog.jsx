import { Dialog } from './Dialog'
import { Button } from './Button'

/** <ConfirmDialog open onOpenChange title description confirmLabel="Deactivate" tone="danger|primary" loading onConfirm={fn} /> */
export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel = 'Confirm', tone = 'danger', loading, onConfirm }) {
  return (
    <Dialog
      open={open} onOpenChange={onOpenChange} title={title} size="sm"
      footer={<>
        <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={loading}>Cancel</Button>
        <Button variant={tone} loading={loading} onClick={onConfirm}>{confirmLabel}</Button>
      </>}
    >
      <p className="text-sm text-ink-soft">{description}</p>
    </Dialog>
  )
}
