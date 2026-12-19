import { useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangle } from 'lucide-react'
import { enqueue } from '../../offline/queue'
import { BigButton, BottomSheet, Bi, Chip } from './common'
import { PhotoField } from './PhotoField'

const PROBLEMS = ['Engine / इंजन', 'Tyre / टायर', 'Belt / बेल्ट', 'Hydraulic / हाइड्रोलिक', 'Stuck in mud / कीचड़ में फँसा', 'Other / अन्य']
const SEVERITY = [['minor', 'Can continue slowly'], ['major', 'Must stop'], ['critical', 'Cannot move / unsafe']]

export function BreakdownSheet({ open, onClose, job, userId }) {
  const [problem, setProblem] = useState('')
  const [severity, setSeverity] = useState('major')
  const [photo, setPhoto] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const send = async () => {
    if (!problem) return setError('Choose what went wrong.')
    setBusy(true); setError('')
    let coords = {}
    try {
      const pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { timeout: 4000, maximumAge: 60000 }))
      coords = { lat: +pos.coords.latitude.toFixed(6), lon: +pos.coords.longitude.toFixed(6) }
    } catch { /* location is optional */ }
    try {
      await enqueue(userId, { type: 'breakdown', booking_id: job.id, payload: { description: problem, severity, ...coords, ...(photo ? { photo_data: photo } : {}) } })
      toast.warning(navigator.onLine ? 'Breakdown sent to the office' : 'Saved. It will reach the office as soon as you are online.')
      setProblem(''); setPhoto(null); onClose()
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="Report breakdown / खराबी बताएँ">
      <div className="space-y-4">
        <div>
          <p className="mb-2 text-base font-bold">What happened?</p>
          <div className="flex flex-wrap gap-2">{PROBLEMS.map((p) => <Chip key={p} active={problem === p} onClick={() => setProblem(p)}>{p}</Chip>)}</div>
        </div>
        <div>
          <p className="mb-2 text-base font-bold">How bad?</p>
          <div className="flex flex-wrap gap-2">{SEVERITY.map(([k, l]) => <Chip key={k} active={severity === k} onClick={() => setSeverity(k)}>{l}</Chip>)}</div>
        </div>
        <PhotoField label="Photo (optional)" value={photo} onChange={setPhoto} />
        {error && <p role="alert" className="text-base font-bold text-danger">{error}</p>}
        <p className="text-sm text-ink-muted">The job timer pauses. The time stopped is recorded as downtime and is not billed unless the office decides otherwise.</p>
        <BigButton tone="danger" onClick={send} loading={busy} icon={AlertTriangle}><Bi en="Send breakdown" hi="खराबी भेजें" /></BigButton>
      </div>
    </BottomSheet>
  )
}
