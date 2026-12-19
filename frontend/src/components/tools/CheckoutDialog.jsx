import { useEffect, useState } from 'react'
import { addDays, format } from 'date-fns'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input, Select, Textarea } from '../ui'
import { checkoutTool } from '../../services/tools'
import { errorMessage, fieldErrors } from '../../utils/errors'
import { formatINR, todayISO } from '../../utils/format'
import { cn } from '../../utils/cn'
import { FarmerPicker } from './FarmerPicker'
import { PhotoPicker } from './PhotoPicker'
import { CONDITIONS } from './toolStatus'

const plus = (n) => format(addDays(new Date(`${todayISO()}T00:00:00`), n), 'yyyy-MM-dd')

export function CheckoutDialog({ open, onOpenChange, tools, tool, policy, onDone }) {
  const [form, setForm] = useState({})
  const [farmer, setFarmer] = useState(null)
  const [photos, setPhotos] = useState([])
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) {
      setForm({ tool: tool?.id ? String(tool.id) : '', expected_return_date: plus(1), deposit_collected: true, deposit_method: 'cash', initial_condition: 'good', initial_notes: '' })
      setFarmer(null); setPhotos([]); setErrors({})
    }
  }, [open, tool])
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const available = tools.filter((t) => t.display_status === 'available')
  const pick = tools.find((t) => String(t.id) === form.tool)

  const submit = async (e) => {
    e.preventDefault()
    if (!farmer) return setErrors({ farmer: 'Choose the farmer first.' })
    if (!form.tool) return setErrors({ tool: 'Choose a tool.' })
    setSaving(true); setErrors({})
    try {
      await checkoutTool({
        tool: form.tool, farmer: farmer.id, expected_return_date: form.expected_return_date,
        deposit_collected: form.deposit_collected, deposit_method: form.deposit_collected ? form.deposit_method : '',
        initial_condition: form.initial_condition, initial_notes: form.initial_notes,
      }, photos)
      toast.success(`${pick?.code || 'Tool'} checked out to ${farmer.name}`)
      onOpenChange(false); onDone()
    } catch (err) {
      const fe = fieldErrors(err); setErrors(fe)
      if (!Object.keys(fe).length || fe._form) toast.error(fe._form || errorMessage(err))
    } finally { setSaving(false) }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Check out a tool" description="Pick the farmer, the tool and note its condition before it leaves the counter."
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="checkout-form" loading={saving}>Check out</Button></>}>
      <form id="checkout-form" onSubmit={submit} className="space-y-4">
        <Field label="Farmer" required error={errors.farmer}><FarmerPicker value={farmer} onChange={setFarmer} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tool" required error={errors.tool}>
            <Select value={form.tool || ''} onChange={set('tool')} placeholder="Select an available tool"
              options={available.map((t) => ({ value: String(t.id), label: `${t.code} - ${t.name}` }))} />
          </Field>
          <Field label="Expected back" required error={errors.expected_return_date} hint={pick ? `${formatINR(pick.effective_daily_rate)} per day` : undefined}>
            <Input type="date" min={todayISO()} value={form.expected_return_date || ''} onChange={set('expected_return_date')} />
          </Field>
        </div>
        <fieldset className="rounded-md border border-stone-200 p-3">
          <legend className="px-1 text-sm font-semibold text-ink">Deposit {policy ? `(${formatINR(policy.deposit_amount)})` : ''}</legend>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium">
              <input type="checkbox" className="h-5 w-5 accent-forest" checked={!!form.deposit_collected} onChange={(e) => setForm((f) => ({ ...f, deposit_collected: e.target.checked }))} />
              Deposit collected now
            </label>
            {form.deposit_collected && (
              <div className="flex gap-1.5" role="radiogroup" aria-label="Deposit paid by">
                {['cash', 'upi'].map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={form.deposit_method === m} onClick={() => setForm((f) => ({ ...f, deposit_method: m }))}
                    className={cn('h-9 rounded-md border px-4 text-sm font-semibold uppercase transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-harvest',
                      form.deposit_method === m ? 'border-forest bg-forest text-white' : 'border-stone-300 bg-white text-ink-soft hover:border-stone-400')}>{m}</button>
                ))}
              </div>
            )}
          </div>
          {!form.deposit_collected && <p className="mt-2 text-xs text-warning">No deposit means nothing is held against damage or late days.</p>}
        </fieldset>
        <div>
          <p className="mb-1.5 text-sm font-semibold">Condition on handover</p>
          <div className="flex gap-1.5" role="radiogroup" aria-label="Condition on handover">
            {CONDITIONS.map((c) => (
              <button key={c.value} type="button" role="radio" aria-checked={form.initial_condition === c.value} onClick={() => setForm((f) => ({ ...f, initial_condition: c.value }))}
                className={cn('h-10 flex-1 rounded-md border text-sm font-semibold transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-harvest',
                  form.initial_condition === c.value ? 'border-forest bg-forest text-white' : 'border-stone-300 bg-white text-ink-soft hover:border-stone-400')}>{c.label}</button>
            ))}
          </div>
        </div>
        <Field label="Condition notes" error={errors.initial_notes}><Textarea rows={2} value={form.initial_notes || ''} onChange={set('initial_notes')} placeholder="Scratches, battery level, missing nozzle..." /></Field>
        <PhotoPicker label="Handover photos" files={photos} onChange={setPhotos} />
      </form>
    </Dialog>
  )
}
