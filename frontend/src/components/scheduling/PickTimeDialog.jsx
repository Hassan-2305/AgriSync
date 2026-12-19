import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input } from '../ui'
import { scheduleBooking } from '../../services/bookings'
import { fromIstInput } from '../bookings/bookingUtils'
import { errorMessage } from '../../utils/errors'
import { formatNumber } from '../../utils/format'

/** Choose an exact start time for one pending booking. The backend explains why if it does not fit. */
export function PickTimeDialog({ booking, defaultDate, onClose, onScheduled, onFailed }) {
  const [start, setStart] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => { if (booking) { setStart(`${defaultDate}T08:00`); setError('') } }, [booking, defaultDate])

  const submit = async (e) => {
    e.preventDefault()
    if (!start) { setError('Choose a start date and time.'); return }
    setSaving(true); setError('')
    try {
      const res = await scheduleBooking(booking.id, fromIstInput(start))
      toast.success(res.message)
      onClose(); onScheduled(booking, res.booking)
    } catch (err) {
      const message = errorMessage(err)
      setError(message)
      onFailed?.(booking, message)
    } finally { setSaving(false) }
  }

  return (
    <Dialog open={!!booking} onOpenChange={(o) => !o && onClose()} size="sm" title="Pick a start time"
      description={booking ? `${booking.reference} - ${booking.farmer_name}, about ${formatNumber(booking.estimated_duration_hours)} hours` : ''}
      footer={<>
        <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button type="submit" form="pick-time-form" loading={saving}>Schedule at this time</Button>
      </>}>
      <form id="pick-time-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <p role="alert" className="rounded border border-warning-border bg-warning-soft px-3 py-2 text-sm text-ink">{error}</p>}
        <Field label="Start" hint="Working hours are 06:00 to 18:00. Machines and an operator must all be free for the whole job.">
          <Input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} autoFocus />
        </Field>
      </form>
    </Dialog>
  )
}
