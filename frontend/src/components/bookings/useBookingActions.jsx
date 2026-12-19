import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Button, ConfirmDialog, Dialog } from '../ui'
import { CompleteJobDialog } from './CompleteJobDialog'
import { StartJobDialog } from './StartJobDialog'
import { cancelBooking, scheduleBooking } from '../../services/bookings'
import { errorCode, errorMessage } from '../../utils/errors'

/**
 * All the "do something to a booking" logic in one place, shared by the Bookings page,
 * the booking drawer and the Scheduling page.
 *   const actions = useBookingActions({ onChanged: refresh, onEdit: openForm })
 *   actions.run('schedule', booking)   // or 'start' | 'complete' | 'cancel' | 'edit' | 'invoice'
 *   ...render {actions.dialogs} once
 */
export function useBookingActions({ onChanged, onEdit }) {
  const navigate = useNavigate()
  const [startTarget, setStartTarget] = useState(null)
  const [completeTarget, setCompleteTarget] = useState(null)
  const [cancelTarget, setCancelTarget] = useState(null)
  const [cancelling, setCancelling] = useState(false)
  const [noCapacity, setNoCapacity] = useState(null) // { booking, message }
  const [busyId, setBusyId] = useState(null)

  const schedule = async (booking) => {
    setBusyId(booking.id)
    try {
      const res = await scheduleBooking(booking.id)
      toast.success(res.message)
      onChanged(res.booking)
    } catch (err) {
      if (errorCode(err) === 'no_capacity') setNoCapacity({ booking, message: errorMessage(err) })
      else toast.error(errorMessage(err))
    } finally { setBusyId(null) }
  }

  const confirmCancel = async () => {
    setCancelling(true)
    try {
      await cancelBooking(cancelTarget.id)
      toast.success(`${cancelTarget.reference} cancelled`)
      setCancelTarget(null)
      onChanged()
    } catch (err) { toast.error(errorMessage(err)) } finally { setCancelling(false) }
  }

  const run = (action, booking) => {
    if (action === 'schedule') return schedule(booking)
    if (action === 'start') return setStartTarget(booking)
    if (action === 'complete') return setCompleteTarget(booking)
    if (action === 'cancel') return setCancelTarget(booking)
    if (action === 'edit') return onEdit?.(booking)
    if (action === 'invoice') return navigate(`/billing?search=${booking.invoice.reference}`)
  }

  const dialogs = (
    <>
      <StartJobDialog booking={startTarget} onClose={() => setStartTarget(null)} onDone={() => onChanged()} />
      <CompleteJobDialog booking={completeTarget} onClose={() => setCompleteTarget(null)} onDone={() => onChanged()} />
      <ConfirmDialog open={!!cancelTarget} onOpenChange={(o) => !o && setCancelTarget(null)} loading={cancelling}
        title="Cancel this booking?" confirmLabel="Cancel booking"
        description={cancelTarget ? `${cancelTarget.reference} for ${cancelTarget.farmer_name} will be cancelled and any machines or operator held for it are released. This cannot be undone.` : ''}
        onConfirm={confirmCancel} />
      <Dialog open={!!noCapacity} onOpenChange={(o) => !o && setNoCapacity(null)} size="sm" title="Could not schedule yet"
        description={noCapacity ? `${noCapacity.booking.reference} - ${noCapacity.booking.farmer_name}` : ''}
        footer={<Button onClick={() => setNoCapacity(null)}>Got it</Button>}>
        <p className="rounded border border-warning-border bg-warning-soft px-3 py-2.5 text-sm text-ink">{noCapacity?.message}</p>
        <p className="mt-3 text-sm text-ink-muted">Nothing was changed. The booking stays pending, so you can try again after freeing capacity or pick a different time.</p>
      </Dialog>
    </>
  )

  return { run, dialogs, busyId }
}
