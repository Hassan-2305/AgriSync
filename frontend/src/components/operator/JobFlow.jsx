import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangle, ArrowLeft, CheckCircle2, CloudUpload, Fuel, MapPin, Pause, Phone, Play, Square, Navigation } from 'lucide-react'
import { enqueue } from '../../offline/queue'
import { cn } from '../../utils/cn'
import { formatTime } from '../../utils/format'
import { BigButton, BigInput, Bi, Chip, clock, hoursText, mapsUrl, useNow } from './common'
import { Progress } from './JobCard'
import { jobStage, unitLabel } from './jobState'
import { PhotoField } from './PhotoField'
import { SignaturePad } from './SignaturePad'
import { FuelSheet } from './FuelSheet'
import { BreakdownSheet } from './BreakdownSheet'

function Section({ title, children, className }) {
  return (
    <section className={cn('rounded-2xl border-2 border-stone-200 bg-white p-4', className)}>
      {title && <h3 className="micro-label mb-3 text-ink-muted">{title}</h3>}
      {children}
    </section>
  )
}

function Fact({ label, value }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm font-semibold text-ink-muted">{label}</dt>
      <dd className="num truncate font-display text-lg font-extrabold text-ink">{value}</dd>
    </div>
  )
}

export function JobFlow({ job, userId, pending, onBack }) {
  const stage = jobStage(job)
  const [fuelOpen, setFuelOpen] = useState(false)
  const [breakOpen, setBreakOpen] = useState(false)
  const [finishing, setFinishing] = useState(false)
  const machine = job.equipment[0]

  return (
    <div className="space-y-4 animate-fade-in">
      <button type="button" onClick={onBack} className="press -ml-1 flex min-h-[2.75rem] items-center gap-1.5 rounded-lg px-2 text-base font-bold text-forest active:bg-stone-200">
        <ArrowLeft className="h-5 w-5" aria-hidden /> All jobs
      </button>

      <Section>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="num text-sm font-bold text-ink-muted">{job.reference} · {formatTime(job.scheduled_start)}-{formatTime(job.scheduled_end)}</p>
            <h2 className="font-display text-2xl font-extrabold tracking-tight text-ink">{job.farmer.name}</h2>
            <p className="mt-0.5 flex items-center gap-1.5 text-base font-semibold text-ink-soft"><MapPin className="h-4 w-4 shrink-0" aria-hidden />{job.field ? `${job.field.name}, ` : ''}{job.farmer.village}</p>
          </div>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-stone-200 pt-3">
          <Fact label="Service" value={job.service.name} />
          <Fact label="Booked" value={`${Number(job.quantity)} ${unitLabel(job.service.unit)}`} />
          <Fact label="Machine" value={machine ? `${machine.code}` : '-'} />
          {job.field && <Fact label="Farmer says" value={job.field.declared_text} />}
        </dl>
        <div className="mt-3"><Progress stage={stage} /></div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <a href={`tel:${job.farmer.phone}`} className="press flex min-h-[3rem] items-center justify-center gap-2 rounded-xl border-2 border-stone-300 text-base font-bold active:bg-stone-100"><Phone className="h-5 w-5" aria-hidden />Call / कॉल</a>
          <a href={mapsUrl(job)} target="_blank" rel="noreferrer" className="press flex min-h-[3rem] items-center justify-center gap-2 rounded-xl border-2 border-stone-300 text-base font-bold active:bg-stone-100"><Navigation className="h-5 w-5" aria-hidden />Map / नक्शा</a>
        </div>
        {pending > 0 && <p className="mt-3 flex items-center gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm font-bold text-warning"><CloudUpload className="h-4 w-4 shrink-0" aria-hidden />{pending} update{pending > 1 ? 's' : ''} saved on this phone - will sync when online</p>}
        {job.notes && <p className="mt-3 rounded-lg bg-stone-100 px-3 py-2 text-sm text-ink-soft">{job.notes}</p>}
      </Section>

      {stage === 'start' && <StartStep job={job} userId={userId} />}
      {stage === 'work' && !finishing && <WorkStep job={job} userId={userId} onFuel={() => setFuelOpen(true)} onBreak={() => setBreakOpen(true)} onFinish={() => setFinishing(true)} />}
      {stage === 'work' && finishing && <FinishStep job={job} userId={userId} onCancel={() => setFinishing(false)} onDone={() => setFinishing(false)} />}
      {stage === 'confirm' && <ConfirmStep job={job} userId={userId} />}
      {stage === 'done' && <DoneStep job={job} pending={pending} onBack={onBack} />}

      <FuelSheet open={fuelOpen} onClose={() => setFuelOpen(false)} job={job} userId={userId} />
      <BreakdownSheet open={breakOpen} onClose={() => setBreakOpen(false)} job={job} userId={userId} />
    </div>
  )
}

// ---------------------------------------------------------------- 1. start
function StartStep({ job, userId }) {
  const [meter, setMeter] = useState('')
  const [photo, setPhoto] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const start = async () => {
    const m = Number(meter)
    if (meter === '' || Number.isNaN(m) || m < 0) return setError('Enter the hour-meter reading shown on the machine.')
    setBusy(true); setError('')
    try {
      await enqueue(userId, { type: 'start', booking_id: job.id, payload: { meter_start: m.toFixed(1) } })
      if (photo) await enqueue(userId, { type: 'photo', booking_id: job.id, payload: { image_data: photo, kind: 'field_start' } })
      toast.success('Job started')
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  return (
    <Section title="Step 1 · Start / शुरू करें">
      <div className="space-y-4">
        <BigInput label="Hour meter now / मीटर रीडिंग" unit="h" inputMode="decimal" placeholder="e.g. 1803.0" value={meter} onChange={(e) => setMeter(e.target.value)} error={error} />
        <PhotoField label="Photo of the field before work" hint="Optional but helps if the area is questioned later." value={photo} onChange={setPhoto} />
        <BigButton onClick={start} loading={busy} icon={Play}><Bi en="Start job" hi="काम शुरू करें" /></BigButton>
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------- 2. working
function WorkStep({ job, userId, onFuel, onBreak, onFinish }) {
  const ex = job.execution
  const now = useNow()
  const paused = ex.status === 'paused'
  const seconds = useMemo(() => {
    const total = (now - new Date(ex.start_at)) / 1000
    const open = ex.paused_since ? (now - new Date(ex.paused_since)) / 1000 : 0
    return Math.max(0, total - (ex.downtime_minutes_closed || 0) * 60 - open)
  }, [now, ex])
  const pausedFor = paused ? Math.max(0, (now - new Date(ex.paused_since)) / 1000) : 0
  const [busy, setBusy] = useState(false)
  const [reason, setReason] = useState('')

  const toggle = async () => {
    setBusy(true)
    try {
      await enqueue(userId, paused ? { type: 'resume', booking_id: job.id } : { type: 'pause', booking_id: job.id, payload: { reason: reason || 'Paused' } })
      setReason('')
    } catch (e) { toast.error(e.message) } finally { setBusy(false) }
  }

  return (
    <>
      <Section className={cn('text-center', paused ? 'border-harvest bg-harvest-50' : 'border-forest bg-forest-50')}>
        <p className="micro-label text-ink-muted">{paused ? `Paused · ${ex.pause_reason || ''}` : 'Working time / काम का समय'}</p>
        <p className="num font-display text-[3.25rem] font-extrabold leading-none tracking-tight text-ink" role="timer" aria-live="off">{clock(seconds)}</p>
        {paused && <p className="num mt-1 text-base font-bold text-warning">Stopped for {clock(pausedFor)} (not counted)</p>}
        <p className="mt-2 text-base text-ink-soft">Started {formatTime(ex.start_at)} · meter {ex.meter_start} · diesel {Number(ex.fuel_litres || 0)} L</p>
      </Section>

      {!paused && (
        <div className="flex flex-wrap gap-2" aria-label="Why are you pausing?">
          {['Stuck / फँसा', 'Waiting for farmer', 'Meal break', 'Refuelling'].map((r) => <Chip key={r} active={reason === r} onClick={() => setReason(reason === r ? '' : r)}>{r}</Chip>)}
        </div>
      )}
      <BigButton tone={paused ? 'accent' : 'light'} onClick={toggle} loading={busy} icon={paused ? Play : Pause}>
        {paused ? <Bi en="Resume" hi="फिर शुरू करें" /> : <Bi en="Pause" hi="रोकें" />}
      </BigButton>
      <div className="grid grid-cols-2 gap-3">
        <BigButton tone="light" onClick={onFuel} icon={Fuel}><Bi en="Fuel" hi="डीज़ल" /></BigButton>
        <BigButton tone="light" onClick={onBreak} icon={AlertTriangle} className="!border-danger !text-danger"><Bi en="Breakdown" hi="खराबी" /></BigButton>
      </div>
      <PhotoQuick job={job} userId={userId} />
      <BigButton onClick={onFinish} icon={Square}><Bi en="Complete job" hi="काम पूरा करें" /></BigButton>
    </>
  )
}

function PhotoQuick({ job, userId }) {
  const [photo, setPhoto] = useState(null)
  const count = job.execution?.photos?.length || 0
  const save = async (data) => {
    setPhoto(data)
    if (!data) return
    try { await enqueue(userId, { type: 'photo', booking_id: job.id, payload: { image_data: data, kind: 'other' } }); toast.success('Photo saved'); setPhoto(null) }
    catch (e) { toast.error(e.message) }
  }
  return (
    <Section title={`Photos on this job: ${count}`}>
      <PhotoField label="Add a photo (stuck, progress, damage...)" value={photo} onChange={save} />
    </Section>
  )
}

// ---------------------------------------------------------------- 3. finish
const DOWNTIME_REASONS = ['Stuck in mud / कीचड़', 'Waited for farmer', 'Machine problem', 'Other']

function FinishStep({ job, userId, onCancel }) {
  const ex = job.execution
  const needAcres = job.service.unit === 'acre'
  const [meterEnd, setMeterEnd] = useState('')
  const [acres, setAcres] = useState('')
  const [downMin, setDownMin] = useState('')
  const [downWhy, setDownWhy] = useState('')
  const [notes, setNotes] = useState('')
  const [photo, setPhoto] = useState(null)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    const e = {}
    const me = Number(meterEnd)
    if (meterEnd === '' || Number.isNaN(me)) e.meterEnd = 'Enter the hour-meter reading now.'
    else if (me < Number(ex.meter_start)) e.meterEnd = `Cannot be lower than the start reading (${ex.meter_start}).`
    if (needAcres && !(Number(acres) > 0)) e.acres = 'Enter the area covered in acres.'
    if (acres !== '' && !(Number(acres) > 0)) e.acres = 'Area must be more than zero.'
    if (downMin !== '' && !(Number(downMin) > 0)) e.downMin = 'Enter minutes, or leave empty.'
    if (!photo) e.photo = 'Take a photo of the finished field.'
    setErrors(e)
    if (Object.keys(e).length) return
    setBusy(true)
    try {
      await enqueue(userId, { type: 'photo', booking_id: job.id, payload: { image_data: photo, kind: 'field_end' } })
      await enqueue(userId, { type: 'complete', booking_id: job.id, payload: {
        meter_end: me.toFixed(1), ...(acres !== '' ? { actual_acres: Number(acres).toFixed(2) } : {}),
        ...(downMin !== '' ? { downtime_minutes: Math.round(Number(downMin)), downtime_reason: downWhy } : {}), notes,
      } })
      toast.success('Work recorded. Now ask the farmer to confirm.')
    } catch (err) { toast.error(err.message) } finally { setBusy(false) }
  }

  return (
    <Section title="Step 3 · Finish / पूरा करें">
      <div className="space-y-4">
        <BigInput label="Hour meter at the end / अंतिम रीडिंग" unit="h" inputMode="decimal" placeholder={`started at ${ex.meter_start}`} value={meterEnd} onChange={(e) => setMeterEnd(e.target.value)} error={errors.meterEnd} />
        <BigInput label={needAcres ? 'Area covered / क्षेत्रफल (acres)' : 'Area covered (acres, optional)'} unit="acre" inputMode="decimal"
          value={acres} onChange={(e) => setAcres(e.target.value)} error={errors.acres}
          hint={job.field ? `Farmer's field: ${job.field.declared_text}` : undefined} />
        <PhotoField label="Photo of the finished field" required value={photo} onChange={setPhoto} />
        {errors.photo && <p role="alert" className="-mt-2 text-sm font-semibold text-danger">{errors.photo}</p>}
        <div>
          <p className="mb-2 text-base font-bold">Any other time lost? (not already paused)</p>
          <BigInput label="Minutes lost" unit="min" inputMode="numeric" value={downMin} onChange={(e) => setDownMin(e.target.value)} error={errors.downMin} />
          {downMin !== '' && <div className="mt-2 flex flex-wrap gap-2">{DOWNTIME_REASONS.map((r) => <Chip key={r} active={downWhy === r} onClick={() => setDownWhy(r)}>{r}</Chip>)}</div>}
        </div>
        <label className="block"><span className="mb-1.5 block text-base font-bold">Notes (optional)</span>
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-xl border-2 border-stone-300 bg-white p-3 text-lg focus:border-forest focus:outline-none focus:ring-4 focus:ring-harvest/50" /></label>
        <BigButton onClick={submit} loading={busy} icon={CheckCircle2}><Bi en="Save and ask farmer to confirm" hi="किसान से पुष्टि करवाएँ" /></BigButton>
        <BigButton tone="ghost" onClick={onCancel}>Back to work</BigButton>
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------- 4. farmer confirms
function ConfirmStep({ job, userId }) {
  const ex = job.execution
  const pad = useRef(null)
  const [name, setName] = useState(job.farmer.name)
  const [signed, setSigned] = useState(false)
  const [noSign, setNoSign] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const acre = job.service.unit === 'acre'

  const confirm = async () => {
    if (!name.trim()) return setError("Enter the farmer's name.")
    if (!signed && !noSign) return setError('Ask the farmer to sign, or tick "cannot sign".')
    setBusy(true); setError('')
    try {
      await enqueue(userId, { type: 'confirm', booking_id: job.id, payload: { name: name.trim(), ...(signed && !noSign ? { signature_data: pad.current.toDataURL() } : {}) } })
      toast.success('Confirmed. Thank you!')
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  return (
    <Section title="Step 4 · Farmer confirms / किसान की पुष्टि" className="border-forest">
      <p className="text-base font-semibold text-ink-soft">Please read to the farmer / किसान को दिखाएँ:</p>
      <div className="my-3 rounded-xl bg-forest-50 p-4 text-ink">
        <p className="font-display text-xl font-extrabold tracking-tight">{job.service.name}</p>
        <dl className="mt-3 grid grid-cols-2 gap-3">
          {acre || ex.actual_acres ? <Fact label="Area worked / क्षेत्रफल" value={`${Number(ex.actual_acres || 0).toFixed(2)} acres`} /> : null}
          <Fact label="Working time / समय" value={hoursText(ex.productive_hours)} />
          {ex.downtime_hours > 0 && <Fact label="Stopped (not charged)" value={hoursText(ex.downtime_hours)} />}
          <Fact label="Meter / मीटर" value={`${ex.meter_start} → ${ex.meter_end ?? '-'}`} />
        </dl>
        {job.field && <p className="mt-3 text-sm text-ink-soft">Farmer's field: {job.field.declared_text}</p>}
        {ex.needs_review && <p className="mt-3 rounded-lg bg-warning-soft px-3 py-2 text-sm font-semibold text-warning">The recorded area is different from the field size. The office will confirm the final area with you.</p>}
        <p className="mt-3 text-sm text-ink-muted">The bill is prepared from what is recorded here.</p>
      </div>
      <div className="space-y-4">
        <BigInput label="Farmer's name / किसान का नाम" value={name} onChange={(e) => setName(e.target.value)} />
        {!noSign && <SignaturePad ref={pad} onChange={(isEmpty) => setSigned(!isEmpty)} />}
        <label className="flex min-h-[2.75rem] items-center gap-3 text-base font-semibold text-ink-soft">
          <input type="checkbox" className="h-6 w-6 accent-forest" checked={noSign} onChange={(e) => setNoSign(e.target.checked)} /> Farmer cannot sign - confirmed by name
        </label>
        {error && <p role="alert" className="text-base font-bold text-danger">{error}</p>}
        <BigButton onClick={confirm} loading={busy} icon={CheckCircle2}><Bi en="Confirm" hi="पुष्टि करें" /></BigButton>
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------- 5. done
function DoneStep({ job, pending, onBack }) {
  const ex = job.execution
  return (
    <Section className="border-success bg-success-soft text-center">
      <CheckCircle2 className="mx-auto h-14 w-14 text-success" aria-hidden />
      <h3 className="mt-2 font-display text-2xl font-extrabold tracking-tight text-ink">Job done / काम पूरा</h3>
      {ex && (
        <dl className="mx-auto mt-3 grid max-w-xs grid-cols-2 gap-3 text-left">
          <Fact label="Working time" value={hoursText(ex.productive_hours)} />
          <Fact label="Engine hours" value={hoursText(ex.engine_hours)} />
          {ex.actual_acres ? <Fact label="Area" value={`${Number(ex.actual_acres).toFixed(2)} acres`} /> : null}
          <Fact label="Confirmed by" value={ex.confirmed_by_name || '-'} />
        </dl>
      )}
      {pending > 0 ? <p className="mt-3 text-base font-bold text-warning">Saved on this phone. It will upload when you are online.</p>
        : ex?.needs_review ? <p className="mt-3 text-base font-semibold text-ink-soft">The office will confirm the area before billing.</p>
          : <p className="mt-3 text-base font-semibold text-success">Sent to the office.</p>}
      <BigButton className="mt-4" onClick={onBack}>Back to jobs</BigButton>
    </Section>
  )
}
