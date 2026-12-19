import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input } from '../ui'
import { advanceSubsidy, createAsset, createSubsidyClaim, generateSchedule } from '../../services/finance'
import { errorMessage, fieldErrors } from '../../utils/errors'
import { formatINR } from '../../utils/format'

const useForm = (initial, open) => {
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState({})
  useEffect(() => { if (open) { setForm(initial); setErrors({}) } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  return { form, setForm, errors, setErrors, set: (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value })) }
}

export function AssetDialog({ open, onOpenChange, onSaved }) {
  const { form, errors, setErrors, set } = useForm({ name: '', purchase_cost: '', financed_amount: '', lender: '', emi_amount: '', first_due_date: '', tenure_months: '' }, open)
  const [saving, setSaving] = useState(false)
  const submit = async (e) => {
    e.preventDefault(); setSaving(true); setErrors({})
    try {
      const body = { name: form.name, purchase_cost: form.purchase_cost, lender: form.lender }
      if (form.financed_amount) body.financed_amount = form.financed_amount
      if (form.emi_amount) { body.emi_amount = form.emi_amount; body.first_due_date = form.first_due_date || null; body.tenure_months = Number(form.tenure_months) || 0 }
      const asset = await createAsset(body)
      if (body.emi_amount && body.first_due_date && body.tenure_months) await generateSchedule(asset.id)
      toast.success('Asset added'); onOpenChange(false); onSaved()
    } catch (err) { const fe = fieldErrors(err); setErrors(fe); if (!Object.keys(fe).length || fe._form) toast.error(fe._form || errorMessage(err)) } finally { setSaving(false) }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Add machine / loan" description="If you enter the EMI, first due date and tenure, the repayment schedule is built for you."
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="asset-form" loading={saving}>Save</Button></>}>
      <form id="asset-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Name" error={errors.name} required><Input value={form.name} onChange={set('name')} placeholder="e.g. New combine harvester" /></Field></div>
        <Field label="Purchase cost (INR)" error={errors.purchase_cost} required><Input type="number" min="0" value={form.purchase_cost} onChange={set('purchase_cost')} /></Field>
        <Field label="Loan amount (INR)" error={errors.financed_amount}><Input type="number" min="0" value={form.financed_amount} onChange={set('financed_amount')} /></Field>
        <Field label="Lender" error={errors.lender}><Input value={form.lender} onChange={set('lender')} /></Field>
        <Field label="EMI amount (INR)" error={errors.emi_amount}><Input type="number" min="0" value={form.emi_amount} onChange={set('emi_amount')} /></Field>
        <Field label="First EMI due date" error={errors.first_due_date}><Input type="date" value={form.first_due_date} onChange={set('first_due_date')} /></Field>
        <Field label="Number of EMIs" error={errors.tenure_months}><Input type="number" min="0" value={form.tenure_months} onChange={set('tenure_months')} /></Field>
      </form>
    </Dialog>
  )
}

export function ClaimDialog({ open, onOpenChange, asset, onSaved }) {
  const { form, errors, setErrors, set } = useForm({ scheme_name: '', subsidy_percent: '40', eligible_cost: '' }, open)
  const [saving, setSaving] = useState(false)
  const cost = Number(form.eligible_cost || asset?.purchase_cost || 0)
  const expected = (cost * Number(form.subsidy_percent || 0)) / 100
  const submit = async (e) => {
    e.preventDefault(); setSaving(true); setErrors({})
    try {
      await createSubsidyClaim({ asset: asset.id, scheme_name: form.scheme_name, subsidy_percent: form.subsidy_percent || 0, ...(form.eligible_cost ? { eligible_cost: form.eligible_cost } : {}) })
      toast.success('Subsidy claim started'); onOpenChange(false); onSaved()
    } catch (err) { const fe = fieldErrors(err); setErrors(fe); if (!Object.keys(fe).length) toast.error(errorMessage(err)) } finally { setSaving(false) }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="sm" title="Start subsidy claim" description={asset?.name}
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="claim-form" loading={saving}>Start tracking</Button></>}>
      <form id="claim-form" onSubmit={submit} className="space-y-4">
        <Field label="Scheme name" error={errors.scheme_name} required hint="Use the scheme's real name from your application"><Input value={form.scheme_name} onChange={set('scheme_name')} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Subsidy %" error={errors.subsidy_percent} hint="40% is only an example"><Input type="number" min="0" max="100" step="0.01" value={form.subsidy_percent} onChange={set('subsidy_percent')} /></Field>
          <Field label="Eligible cost (INR)" error={errors.eligible_cost} hint="Blank = purchase cost"><Input type="number" min="0" value={form.eligible_cost} onChange={set('eligible_cost')} /></Field>
        </div>
        <p className="rounded border border-stone-200 bg-stone-50 px-3 py-2 text-sm">Expected subsidy: <b className="num">{formatINR(expected)}</b> <span className="text-xs text-ink-muted">(estimate - not guaranteed; verify eligibility)</span></p>
      </form>
    </Dialog>
  )
}

const NEXT = { draft: ['applied'], applied: ['under_review', 'approved', 'rejected'], under_review: ['approved', 'rejected'], approved: ['received', 'rejected'], received: [], rejected: ['draft'] }
export const CLAIM_LABEL = { draft: 'Draft', applied: 'Applied', under_review: 'Under review', approved: 'Approved', received: 'Received', rejected: 'Rejected' }

export function AdvanceDialog({ open, onOpenChange, claim, onSaved }) {
  const { form, setForm, errors, setErrors, set } = useForm({ status: '', note: '', application_reference: '', actual_received: '' }, open)
  const [saving, setSaving] = useState(false)
  const options = claim ? NEXT[claim.status] : []
  useEffect(() => { if (open && options.length) setForm((f) => ({ ...f, status: options[0], application_reference: claim.application_reference })) }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async (e) => {
    e.preventDefault(); setSaving(true); setErrors({})
    try {
      await advanceSubsidy(claim.id, { status: form.status, note: form.note, application_reference: form.application_reference, ...(form.status === 'received' ? { actual_received: form.actual_received } : {}) })
      toast.success(`Marked ${CLAIM_LABEL[form.status].toLowerCase()}`); onOpenChange(false); onSaved()
    } catch (err) { toast.error(errorMessage(err)) } finally { setSaving(false) }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="sm" title="Update claim status" description={claim?.scheme_name}
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="adv-form" loading={saving}>Save</Button></>}>
      <form id="adv-form" onSubmit={submit} className="space-y-4">
        <Field label="New status"><select className="h-10 w-full rounded border border-stone-300 bg-white px-3 text-sm" value={form.status} onChange={set('status')}>{options.map((o) => <option key={o} value={o}>{CLAIM_LABEL[o]}</option>)}</select></Field>
        {(form.status === 'applied' || claim?.application_reference) && <Field label="Application / acknowledgement number" error={errors.application_reference}><Input value={form.application_reference} onChange={set('application_reference')} /></Field>}
        {form.status === 'received' && <Field label="Amount received (INR)" required><Input type="number" min="0" step="0.01" value={form.actual_received} onChange={set('actual_received')} /></Field>}
        <Field label="Note" hint="Optional"><Input value={form.note} onChange={set('note')} maxLength={300} /></Field>
      </form>
    </Dialog>
  )
}
