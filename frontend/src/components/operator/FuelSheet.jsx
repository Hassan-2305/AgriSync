import { useState } from 'react'
import { toast } from 'sonner'
import { Fuel } from 'lucide-react'
import { enqueue } from '../../offline/queue'
import { BigButton, BigInput, BottomSheet, Bi } from './common'
import { PhotoField } from './PhotoField'

/** Record a diesel fill against this job's machine. Operators enter litres + meter only (no prices). */
export function FuelSheet({ open, onClose, job, userId }) {
  const [litres, setLitres] = useState('')
  const [meter, setMeter] = useState('')
  const [receipt, setReceipt] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const machine = job.equipment[0]

  const save = async () => {
    const l = Number(litres)
    if (!(l > 0)) return setError('Enter the litres filled.')
    if (l > 500) return setError('That is too many litres for one fill. Check the number.')
    setBusy(true); setError('')
    try {
      await enqueue(userId, { type: 'fuel', booking_id: job.id, payload: {
        litres: l.toFixed(2), ...(meter !== '' ? { meter_reading: Number(meter).toFixed(1) } : {}),
        ...(receipt ? { receipt_data: receipt } : {}),
      } })
      toast.success(`Fuel noted: ${l} L`)
      setLitres(''); setMeter(''); setReceipt(null); onClose()
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="Diesel filled / डीज़ल भरा">
      <p className="mb-4 text-base text-ink-soft">Against <b className="text-ink">{machine ? `${machine.code} ${machine.name}` : 'this job'}</b> · {job.reference}</p>
      <div className="space-y-4">
        <BigInput label="Litres / लीटर" unit="L" inputMode="decimal" value={litres} onChange={(e) => setLitres(e.target.value)} error={error} autoFocus />
        <BigInput label="Hour meter now (optional)" unit="h" inputMode="decimal" value={meter} onChange={(e) => setMeter(e.target.value)} hint="Helps the office check diesel per hour." />
        <PhotoField label="Receipt photo (optional)" value={receipt} onChange={setReceipt} />
        <BigButton onClick={save} loading={busy} icon={Fuel}><Bi en="Save fuel" hi="सहेजें" /></BigButton>
      </div>
    </BottomSheet>
  )
}
