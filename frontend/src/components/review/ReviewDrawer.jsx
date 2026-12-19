import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { AlertTriangle, CheckCircle2, ExternalLink, PenLine } from 'lucide-react'
import { Badge, Button, Drawer, Field, Input, Panel, Textarea } from '../ui'
import { verifyExecution } from '../../services/review'
import { errorMessage, fieldErrors } from '../../utils/errors'
import { formatDateTime, formatINR, formatNumber } from '../../utils/format'
import { cn } from '../../utils/cn'
import { fmtQty } from './reviewMeta'

const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v))

function Stat({ label, value, hint }) {
  return (
    <div className="min-w-0">
      <p className="micro-label">{label}</p>
      <p className="num mt-0.5 break-words font-display text-lg font-extrabold leading-snug tracking-tight">{value ?? '-'}</p>
      {hint && <p className="text-xs text-ink-muted">{hint}</p>}
    </div>
  )
}

function Choice({ checked, onChange, title, detail, name }) {
  return (
    <label className={cn('flex min-h-[3.25rem] cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors focus-within:ring-2 focus-within:ring-harvest', checked ? 'border-forest bg-forest-50' : 'border-stone-200 bg-white hover:border-stone-300')}>
      <input type="radio" name={name} checked={checked} onChange={onChange} className="mt-1 h-4 w-4 accent-forest" />
      <span className="min-w-0"><span className="block text-sm font-semibold">{title}</span><span className="block text-xs text-ink-muted">{detail}</span></span>
    </label>
  )
}

/**
 * Decision panel for one finished job. Sends exactly what POST /fieldwork/executions/:id/verify/ accepts:
 *   acre jobs  -> { accept: 'recorded' | 'declared' } or { approved_acres }
 *   hour jobs  -> optional { approved_hours } + { downtime: [{id, billable}] }
 * The server recomputes the quantity and re-bases the invoice; nothing is calculated "for show" here except the preview line.
 */
export function ReviewDrawer({ execution: e, open, onOpenChange, onDone }) {
  const [choice, setChoice] = useState('recorded')
  const [custom, setCustom] = useState('')
  const [hours, setHours] = useState('')
  const [billable, setBillable] = useState({})
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState({})

  useEffect(() => {
    if (!e) return
    setChoice('recorded')
    setCustom(''); setHours(''); setNote(e.verification_note || ''); setErrors({})
    setBillable(Object.fromEntries((e.downtimes ?? []).map((d) => [d.id, !!d.billable])))
  }, [e?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const unit = e?.billing_unit
  const verified = e?.status === 'verified'
  const rate = Number(e?.agreed_rate ?? 0)

  const preview = useMemo(() => {
    if (!e) return null
    let qty = null
    if (unit === 'acre') qty = choice === 'recorded' ? num(e.actual_acres) : choice === 'declared' ? num(e.reference_acres) : num(custom)
    else if (unit === 'hour') qty = num(hours) ?? num(e.billable_hours)
    else qty = num(e.booked_quantity)
    return qty == null ? null : { qty, amount: Math.round(qty * rate * 100) / 100 }
  }, [e, unit, choice, custom, hours, rate])

  if (!e) return null
  const closedDowntime = (e.downtimes ?? []).filter((d) => d.ended_at)

  const submit = async (ev) => {
    ev.preventDefault()
    const body = { note: note.trim() }
    if (unit === 'acre') {
      if (choice === 'custom') {
        if (!(num(custom) > 0)) { setErrors({ custom: 'Enter an area greater than zero.' }); return }
        body.approved_acres = custom
      } else body.accept = choice
    }
    if (unit === 'hour' && hours !== '') body.approved_hours = hours
    if (closedDowntime.length) body.downtime = closedDowntime.map((d) => ({ id: d.id, billable: !!billable[d.id] }))
    setSaving(true); setErrors({})
    try {
      await verifyExecution(e.id, body)
      toast.success(`${e.reference} verified and billed`)
      onOpenChange(false); onDone?.()
    } catch (err) {
      const fe = fieldErrors(err)
      setErrors(fe)
      toast.error(fe._form || errorMessage(err))
    } finally { setSaving(false) }
  }

  const overBooked = unit === 'acre' && e.reference_acres != null && preview && preview.qty > Number(e.reference_acres) * 1.0001 && choice === 'custom'

  return (
    <Drawer open={open} onOpenChange={onOpenChange} width="xl" title={`${e.farmer_name} - ${e.reference}`} description={`${e.service} - ${e.village}`}
      actions={<Link to={`/bookings?booking=${e.booking}`} className="mr-1 hidden h-10 items-center gap-1.5 rounded-md px-3 text-sm font-semibold text-forest hover:bg-stone-100 sm:flex">Booking <ExternalLink className="h-3.5 w-3.5" aria-hidden /></Link>}>
      <form onSubmit={submit} className="space-y-5 p-5">
        {e.review_reason && !verified && (
          <p role="note" className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-soft px-3 py-2.5 text-sm text-warning">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{e.review_reason}
          </p>
        )}

        <Panel title="What the operator recorded" caption={e.operator ? `${e.operator}${e.equipment ? ` on ${e.equipment}` : ''}` : e.equipment ?? undefined}>
          <div className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
            <Stat label="Booked" value={fmtQty(e.booked_quantity, unit)} />
            {unit === 'acre' && <Stat label="Recorded area" value={`${formatNumber(e.actual_acres)} ac`} hint={e.area_difference_pct != null ? `${e.area_difference_pct > 0 ? '+' : ''}${formatNumber(e.area_difference_pct)}% vs ${formatNumber(e.reference_acres)} ac` : undefined} />}
            <Stat label="Engine hours" value={formatNumber(e.engine_hours)} />
            <Stat label="Productive" value={`${formatNumber(e.productive_hours)} h`} />
            <Stat label="Downtime" value={`${formatNumber(e.downtime_hours)} h`} />
            {unit === 'hour' && <Stat label="Billable hours" value={`${formatNumber(e.billable_hours)} h`} />}
            <Stat label="Meter" value={e.meter_start != null ? `${formatNumber(e.meter_start)} to ${formatNumber(e.meter_end)}` : '-'} />
            <Stat label="Finished" value={e.end_at ? formatDateTime(e.end_at) : 'Not finished'} />
          </div>
          {e.notes && <p className="mt-4 rounded-md bg-stone-50 px-3 py-2 text-sm text-ink-soft"><span className="micro-label mr-2">Operator note</span>{e.notes}</p>}
        </Panel>

        {(e.photos?.length > 0 || e.signature_url || e.farmer_confirmed) && (
          <Panel title="Evidence" caption={e.farmer_confirmed ? `Confirmed by ${e.confirmed_by_name || 'the farmer'}` : 'The farmer has not confirmed on the phone'}>
            <div className="flex flex-wrap gap-3">
              {e.photos.map((p) => (
                <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="group relative block overflow-hidden rounded-md border border-stone-200 focus-visible:ring-2 focus-visible:ring-harvest">
                  <img src={p.url} alt={`${p.kind.replace(/_/g, ' ')} photo`} loading="lazy" className="h-24 w-32 object-cover transition-transform duration-200 group-hover:scale-105" />
                  <span className="absolute inset-x-0 bottom-0 bg-ink/65 px-1.5 py-0.5 text-[10px] font-semibold capitalize text-white">{p.kind.replace(/_/g, ' ')}</span>
                </a>
              ))}
              {e.signature_url && (
                <a href={e.signature_url} target="_blank" rel="noreferrer" className="block rounded-md border border-stone-200 bg-white p-1 focus-visible:ring-2 focus-visible:ring-harvest">
                  <img src={e.signature_url} alt="Farmer signature" className="h-24 w-36 object-contain" />
                  <span className="flex items-center gap-1 px-1 text-[10px] font-semibold text-ink-muted"><PenLine className="h-3 w-3" aria-hidden />Signature</span>
                </a>
              )}
            </div>
          </Panel>
        )}

        {closedDowntime.length > 0 && (
          <Panel title="Downtime" caption="Tick the stops the farmer should pay for. The rest comes off the bill.">
            <ul className="divide-y divide-stone-100">
              {closedDowntime.map((d) => (
                <li key={d.id}>
                  <label className={cn('flex min-h-[3rem] items-center gap-3 py-2.5', verified ? 'cursor-default' : 'cursor-pointer')}>
                    <input type="checkbox" checked={!!billable[d.id]} disabled={verified} onChange={(ev) => setBillable((b) => ({ ...b, [d.id]: ev.target.checked }))} className="h-4 w-4 accent-forest" />
                    <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{d.reason || 'Stopped'}</span><span className="block text-xs text-ink-muted">{formatDateTime(d.started_at)}</span></span>
                    <span className="num text-sm font-semibold">{formatNumber(d.minutes)} min</span>
                    <Badge tone={billable[d.id] ? 'brand' : 'neutral'}>{billable[d.id] ? 'Billable' : 'Not billed'}</Badge>
                  </label>
                </li>
              ))}
            </ul>
          </Panel>
        )}

        {verified ? (
          <Panel title="Decision made" caption={`Verified ${formatDateTime(e.verified_at)}`}>
            <p className="flex items-center gap-2 text-sm"><CheckCircle2 className="h-4 w-4 text-success" aria-hidden />Billed <strong className="num">{fmtQty(e.authorised_quantity, unit)}</strong>{e.invoice && <> on invoice <Link to={`/billing?invoice=${e.invoice.id}`} className="font-semibold text-forest underline-offset-2 hover:underline">{e.invoice.reference}</Link> ({formatINR(e.invoice.total_amount)})</>}.</p>
            {e.verification_note && <p className="mt-2 text-sm text-ink-soft">Note: {e.verification_note}</p>}
          </Panel>
        ) : (
          <Panel title="Your decision" caption="This becomes the quantity on the invoice.">
            <div className="space-y-3">
              {unit === 'acre' && (
                <fieldset className="space-y-2">
                  <legend className="sr-only">Billable area</legend>
                  <Choice name="area" checked={choice === 'recorded'} onChange={() => setChoice('recorded')} title={`Bill the recorded area: ${formatNumber(e.actual_acres)} acres`} detail="What the operator measured on the field." />
                  {e.reference_acres != null && <Choice name="area" checked={choice === 'declared'} onChange={() => setChoice('declared')} title={`Bill the booked / declared area: ${formatNumber(e.reference_acres)} acres`} detail="What the farmer asked for when booking." />}
                  <Choice name="area" checked={choice === 'custom'} onChange={() => setChoice('custom')} title="Enter another area" detail="After speaking to the farmer or checking the map." />
                  {choice === 'custom' && <Field label="Billable acres" error={errors.approved_acres || errors.custom} required><Input type="number" inputMode="decimal" min="0.01" step="0.01" value={custom} onChange={(ev) => setCustom(ev.target.value)} autoFocus /></Field>}
                  {overBooked && <p className="text-xs text-warning">This is more than the booked area. Make sure the farmer agrees.</p>}
                </fieldset>
              )}
              {unit === 'hour' && (
                <Field label="Billable hours" hint={`Leave empty to bill ${formatNumber(e.billable_hours)} h (productive time plus the downtime you ticked).`} error={errors.approved_hours}>
                  <Input type="number" inputMode="decimal" min="0" step="0.25" value={hours} onChange={(ev) => setHours(ev.target.value)} placeholder={String(e.billable_hours ?? '')} />
                </Field>
              )}
              {unit === 'day' && <p className="text-sm text-ink-soft">Billed per day at the booked quantity: {fmtQty(e.booked_quantity, unit)}.</p>}
              <Field label="Note for the record" hint="Why you decided this. Kept with the job." error={errors.note}><Textarea rows={2} maxLength={300} value={note} onChange={(ev) => setNote(ev.target.value)} /></Field>
              {preview && (
                <p className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg bg-stone-100 px-3 py-2.5 text-sm" aria-live="polite">
                  <span className="text-ink-soft">Invoice base: <span className="num font-semibold text-ink">{fmtQty(preview.qty, unit)}</span> x {formatINR(rate)}</span>
                  <span className="num font-display text-lg font-extrabold tracking-tight">{formatINR(preview.amount)}</span>
                </p>
              )}
              {e.invoice && <p className="text-xs text-ink-muted">Invoice {e.invoice.reference} already exists ({e.invoice.status}); it will be re-based on this quantity, never below what has been paid.</p>}
              {errors._form && <p role="alert" className="text-sm text-danger">{errors._form}</p>}
            </div>
          </Panel>
        )}

        {!verified && (
          <div className="sticky bottom-0 -mx-5 flex justify-end gap-2 border-t border-stone-200 bg-canvas/95 px-5 py-3 backdrop-blur">
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>Not now</Button>
            <Button type="submit" loading={saving}>Verify and bill</Button>
          </div>
        )}
      </form>
    </Drawer>
  )
}
