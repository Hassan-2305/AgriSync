import { useState } from 'react'
import { Check, Pencil, X } from 'lucide-react'
import { toast } from 'sonner'
import { Badge, Button, Input } from '../ui'
import { updateService } from '../../services/serviceCatalog'
import { BILLING_UNITS } from '../../utils/constants'
import { errorMessage, fieldErrors } from '../../utils/errors'
import { formatINR, formatNumber } from '../../utils/format'

/** Price cell with inline edit: pencil -> input -> save (PATCH unit_price) / cancel. */
export function PriceEditor({ service, canEdit, onSaved }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const start = () => { setValue(String(service.unit_price)); setError(''); setEditing(true) }
  const cancel = () => { setEditing(false); setError('') }

  const save = async (e) => {
    e.preventDefault()
    if (!(Number(value) > 0)) return setError('Price must be greater than zero.')
    if (Number(value) === Number(service.unit_price)) return cancel()
    setSaving(true)
    try {
      const updated = await updateService(service.id, { unit_price: Number(value).toFixed(2) })
      toast.success(`${service.name} is now ${formatINR(updated.unit_price)} ${BILLING_UNITS[service.billing_unit]}`)
      setEditing(false)
      onSaved(updated)
    } catch (err) {
      const fe = fieldErrors(err)
      if (fe.unit_price) setError(fe.unit_price)
      else toast.error(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  if (!editing) {
    return (
      <div className="flex items-center justify-end gap-1">
        <span className="num font-kpi rounded-md bg-forest-50 px-2 py-0.5 text-lg text-forest-700">{formatINR(service.unit_price)}</span>
        <span className="text-xs text-ink-muted">/ {service.billing_unit}</span>
        {canEdit && <Button variant="ghost" size="icon" aria-label={`Edit price of ${service.name}`} onClick={start}><Pencil className="h-4 w-4" /></Button>}
      </div>
    )
  }
  return (
    <form onSubmit={save} className="flex flex-col items-end gap-1" noValidate>
      <div className="flex items-center gap-1">
        <Input type="number" min="1" step="0.01" inputMode="decimal" autoFocus aria-label={`New price of ${service.name}`} aria-invalid={!!error || undefined}
          error={!!error} className="w-28 text-right" value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && cancel()} />
        <Button type="submit" size="icon" loading={saving} aria-label="Save price"><Check className="h-4 w-4" /></Button>
        <Button type="button" variant="secondary" size="icon" onClick={cancel} disabled={saving} aria-label="Cancel"><X className="h-4 w-4" /></Button>
      </div>
      {error && <p role="alert" className="text-xs font-medium text-danger">{error}</p>}
    </form>
  )
}

/** Status cell: shows Active/Inactive; managers toggle through a switch-style button. */
export function ActiveToggle({ service, canEdit, onSaved }) {
  const [saving, setSaving] = useState(false)
  const toggle = async () => {
    setSaving(true)
    try {
      const updated = await updateService(service.id, { is_active: !service.is_active })
      toast.success(`${service.name} ${updated.is_active ? 'is now bookable' : 'is hidden from new bookings'}`)
      onSaved(updated)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }
  if (!canEdit) return <Badge tone={service.is_active ? 'success' : 'neutral'} dot>{service.is_active ? 'Active' : 'Inactive'}</Badge>
  return (
    <button type="button" role="switch" aria-checked={service.is_active} aria-label={`${service.name} active`} disabled={saving} onClick={toggle}
      className="flex h-10 items-center gap-2 text-xs font-semibold text-ink-soft disabled:opacity-50">
      <span className={`relative h-5 w-9 rounded-full transition-colors ${service.is_active ? 'bg-forest' : 'bg-stone-400'}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${service.is_active ? 'left-[1.125rem]' : 'left-0.5'}`} />
      </span>
      {service.is_active ? 'Active' : 'Inactive'}
    </button>
  )
}

export const workRate = (service) => service.acres_per_hour ? `${formatNumber(service.acres_per_hour)} acres / hour` : '-'
