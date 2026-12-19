import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input } from '../ui'
import { startBooking } from '../../services/bookings'
import { errorMessage, fieldErrors } from '../../utils/errors'

/** Mark a scheduled job as started. The meter reading is optional. */
export function StartJobDialog({ booking, onClose, onDone }) {
  const [meter, setMeter] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => { setMeter(''); setError('') }, [booking])

  const submit = async (e) => {
    e.preventDefault()
    setSaving(true); setError('')
    try {
      await startBooking(booking.id, meter === '' ? {} : { meter_start: meter })
      toast.success(`${booking.reference} started`)
      onClose(); onDone()
    } catch (err) {
      const fe = fieldErrors(err)
      setError(fe.meter_start || fe._form || errorMessage(err))
    } finally { setSaving(false) }
  }

  return (
    <Dialog open={!!booking} onOpenChange={(o) => !o && onClose()} size="sm" title="Start job"
      description={booking ? `${booking.reference} - ${booking.farmer_name}` : ''}
      footer={<>
        <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button type="submit" form="start-job-form" loading={saving}>Start job</Button>
      </>}>
      <form id="start-job-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <p role="alert" className="rounded border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <Field label="Meter reading at start (hours)" hint="Optional. Only needed for tractors and combines.">
          <Input type="number" min="0" step="0.1" inputMode="decimal" value={meter} onChange={(e) => setMeter(e.target.value)} autoFocus />
        </Field>
      </form>
    </Dialog>
  )
}
