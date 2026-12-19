import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Badge, Button, Dialog, Field, Input, Textarea } from '../ui'
import { returnTool, settleRental, settlementPreview } from '../../services/tools'
import { useAsync } from '../../hooks/useAsync'
import { useDebounce } from '../../hooks/useDebounce'
import { errorMessage, fieldErrors } from '../../utils/errors'
import { formatDate } from '../../utils/format'
import { cn } from '../../utils/cn'
import { PhotoPicker } from './PhotoPicker'
import { SettlementBreakdown } from './SettlementBreakdown'
import { CONDITIONS, dayWord } from './toolStatus'

/**
 * rental.status 'open'/'unreachable' -> record the return (+ optionally settle, managers).
 * rental.status 'returned'           -> settle only (managers).
 * Operators can record the return and damage description; the money part is manager-only.
 */
export function ReturnDialog({ open, onOpenChange, rental, isManager, onDone }) {
  const settleOnly = rental?.status === 'returned'
  const [cond, setCond] = useState('good')
  const [notes, setNotes] = useState('')
  const [dmgDesc, setDmgDesc] = useState('')
  const [dmgAmt, setDmgAmt] = useState('')
  const [method, setMethod] = useState('cash')
  const [photos, setPhotos] = useState([])
  const [dmgPhotos, setDmgPhotos] = useState([])
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [alsoSettle, setAlsoSettle] = useState(true)

  useEffect(() => {
    if (open && rental) {
      setCond(rental.return_condition || 'good'); setNotes(''); setDmgDesc(rental.damage_description || '')
      setDmgAmt(''); setMethod('cash'); setPhotos([]); setDmgPhotos([]); setErrors({}); setAlsoSettle(true)
    }
  }, [open, rental])

  const debounced = useDebounce(dmgAmt, 350)
  const wantsPreview = open && isManager && !!rental
  const { data: preview, loading: previewing, error: previewError } = useAsync(
    () => settlementPreview(rental.id, Number(debounced) > 0 ? debounced : undefined), [rental?.id, debounced, open], { enabled: wantsPreview })

  if (!rental) return null
  const damaged = cond === 'damaged'
  const money = isManager && (settleOnly || alsoSettle)

  const submit = async (e) => {
    e.preventDefault()
    setSaving(true); setErrors({})
    try {
      if (settleOnly) {
        await settleRental(rental.id, { damage_amount: dmgAmt || 0, damage_description: dmgDesc, refund_method: method })
        toast.success(`${rental.tool_code} settled`)
      } else {
        await returnTool(rental.id, {
          return_condition: cond, return_notes: notes, damage_description: dmgDesc,
          ...(isManager && alsoSettle ? { settle_now: true, damage_amount: dmgAmt || 0, refund_method: method } : {}),
        }, photos, dmgPhotos)
        toast.success(isManager && alsoSettle ? `${rental.tool_code} returned and settled` : `${rental.tool_code} back in stock${isManager ? ' - settle when ready' : ''}`)
      }
      onOpenChange(false); onDone()
    } catch (err) {
      const fe = fieldErrors(err); setErrors(fe)
      if (!Object.keys(fe).length || fe._form) toast.error(fe._form || errorMessage(err))
    } finally { setSaving(false) }
  }

  const title = settleOnly ? `Settle ${rental.tool_code}` : `Return ${rental.tool_code}`
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="lg" title={title}
      description={`${rental.farmer_name} - ${rental.village} - due ${formatDate(rental.expected_return_date)}`}
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button type="submit" form="return-form" loading={saving}>{settleOnly ? 'Settle and close' : money ? 'Return and settle' : 'Record return'}</Button></>}>
      <form id="return-form" onSubmit={submit} className="space-y-4">
        {rental.days_overdue > 0 && !settleOnly && <Badge tone="danger" dot>{dayWord(rental.days_overdue)} overdue</Badge>}
        {!settleOnly && (
          <>
            <div>
              <p className="mb-1.5 text-sm font-semibold">Condition on return</p>
              <div className="flex gap-1.5" role="radiogroup" aria-label="Condition on return">
                {CONDITIONS.map((c) => (
                  <button key={c.value} type="button" role="radio" aria-checked={cond === c.value} onClick={() => setCond(c.value)}
                    className={cn('h-11 flex-1 rounded-md border text-sm font-semibold transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-harvest',
                      cond === c.value ? (c.value === 'damaged' ? 'border-danger bg-danger text-white' : 'border-forest bg-forest text-white') : 'border-stone-300 bg-white text-ink-soft hover:border-stone-400')}>{c.label}</button>
                ))}
              </div>
              {rental.initial_condition && <p className="mt-1.5 text-xs text-ink-muted">Handed over as: {rental.initial_condition}{rental.initial_notes ? ` - ${rental.initial_notes}` : ''}</p>}
            </div>
            <Field label="Notes" error={errors.return_notes}><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything staff should know next time" /></Field>
            <PhotoPicker label="Return photos" files={photos} onChange={setPhotos} />
          </>
        )}
        {(damaged || settleOnly) && (
          <div className="space-y-3 rounded-md border border-danger-border bg-danger-soft/40 p-3">
            <Field label="Damage description" error={errors.damage_description} required={damaged}>
              <Textarea rows={2} value={dmgDesc} onChange={(e) => setDmgDesc(e.target.value)} placeholder="e.g. Cracked tank, leaks at the seam" />
            </Field>
            {!settleOnly && <PhotoPicker label="Damage photos" files={dmgPhotos} onChange={setDmgPhotos} />}
            {isManager ? (
              <Field label="Damage charge authorised (Rs)" hint="Taken from the deposit. Leave empty for no charge." error={errors.damage_amount}>
                <Input type="number" inputMode="decimal" min="0" step="1" value={dmgAmt} onChange={(e) => setDmgAmt(e.target.value)} />
              </Field>
            ) : <p className="text-xs text-ink-soft">A manager will assess the damage amount and settle the deposit.</p>}
          </div>
        )}
        {isManager && !settleOnly && (
          <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="h-5 w-5 accent-forest" checked={alsoSettle} onChange={(e) => setAlsoSettle(e.target.checked)} />
            Settle the deposit now
          </label>
        )}
        {isManager && (
          <div>
            <p className="micro-label mb-2">Settlement preview</p>
            {previewError ? <p className="text-sm text-danger">{previewError}</p> : preview ? <SettlementBreakdown s={preview} loading={previewing} /> : <p className="text-sm text-ink-muted">Calculating...</p>}
            {money && preview?.refund_due > 0 && (
              <div className="mt-3 flex items-center gap-2" role="radiogroup" aria-label="Refund paid by">
                <span className="text-sm font-semibold">Refund paid by</span>
                {['cash', 'upi'].map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={method === m} onClick={() => setMethod(m)}
                    className={cn('h-9 rounded-md border px-4 text-sm font-semibold uppercase focus-visible:ring-2 focus-visible:ring-harvest', method === m ? 'border-forest bg-forest text-white' : 'border-stone-300 text-ink-soft')}>{m}</button>
                ))}
              </div>
            )}
          </div>
        )}
        {!isManager && <p className="rounded-md bg-stone-100 px-3 py-2 text-xs text-ink-soft">Late days, damage and the deposit are settled by a manager.</p>}
      </form>
    </Dialog>
  )
}
