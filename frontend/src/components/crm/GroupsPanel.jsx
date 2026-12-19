import { useState } from 'react'
import { toast } from 'sonner'
import { Plus, Search, Tags, UserMinus, Users } from 'lucide-react'
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, Panel, Select, SkeletonRows } from '../ui'
import { useAsync } from '../../hooks/useAsync'
import { useDebounce } from '../../hooks/useDebounce'
import { addGroupMember, bookForGroup, createGroup, listGroups, removeGroupMember, setGroupRate } from '../../services/crm'
import { listFarmers } from '../../services/farmers'
import { errorMessage, fieldErrors } from '../../utils/errors'
import { formatDate, formatINR, todayISO } from '../../utils/format'

function GroupFormDialog({ open, onOpenChange, villages, onSaved }) {
  const [form, setForm] = useState({ name: '', village: '' })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const submit = async (e) => {
    e.preventDefault(); setSaving(true); setErrors({})
    try { await createGroup(form); toast.success('Group created'); setForm({ name: '', village: '' }); onOpenChange(false); onSaved() }
    catch (err) { const fe = fieldErrors(err); setErrors(fe); if (!Object.keys(fe).length) toast.error(errorMessage(err)) } finally { setSaving(false) }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="New farmer group" size="sm"
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="group-form" loading={saving}>Create</Button></>}>
      <form id="group-form" onSubmit={submit} className="space-y-4">
        <Field label="Group name" error={errors.name} required><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus /></Field>
        <Field label="Village" error={errors.village} required><Select value={form.village} onChange={(e) => setForm({ ...form, village: e.target.value })} placeholder="Select village" options={villages.map((v) => ({ value: v.id, label: v.name }))} /></Field>
      </form>
    </Dialog>
  )
}

function MembersDialog({ group, open, onOpenChange, onChanged }) {
  const [q, setQ] = useState('')
  const dq = useDebounce(q)
  const { data } = useAsync(() => listFarmers({ search: dq, village: group?.village, page_size: 8 }), [dq, group?.village], { enabled: open && !!group })
  if (!group) return null
  const ids = new Set(group.members.map((m) => m.id))
  const run = async (fn, msg) => { try { await fn(); toast.success(msg); onChanged() } catch (err) { toast.error(errorMessage(err)) } }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={`${group.name}: members`} description={`Farmers of ${group.village_name} can be added.`} footer={<Button onClick={() => onOpenChange(false)}>Done</Button>}>
      <div className="space-y-4">
        <ul className="divide-y divide-stone-200 rounded-md border border-stone-200">
          {group.members.length === 0 && <li className="px-3 py-3 text-sm text-ink-muted">No members yet.</li>}
          {group.members.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-2 px-3 py-2"><span className="min-w-0 truncate text-sm font-medium">{m.name} <span className="num text-xs text-ink-muted">{m.phone}</span></span>
              <Button size="icon" variant="ghost" aria-label={`Remove ${m.name}`} onClick={() => run(() => removeGroupMember(group.id, m.id), 'Member removed')}><UserMinus className="h-4 w-4" /></Button></li>
          ))}
        </ul>
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
          <Input className="pl-9" aria-label="Find a farmer to add" placeholder="Find a farmer in this village" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <ul className="space-y-1">
          {(data?.results ?? []).filter((f) => !ids.has(f.id)).map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-2"><span className="truncate text-sm">{f.name} <span className="num text-xs text-ink-muted">{f.phone}</span></span>
              <Button size="sm" variant="secondary" onClick={() => run(() => addGroupMember(group.id, f.id), `${f.name} added`)}>Add</Button></li>
          ))}
        </ul>
      </div>
    </Dialog>
  )
}

function RateDialog({ group, services, open, onOpenChange, onSaved }) {
  const [form, setForm] = useState({ service: '', unit_price: '', valid_from: todayISO(), valid_to: '' })
  const [errors, setErrors] = useState({})
  const submit = async (e) => {
    e.preventDefault(); setErrors({})
    try { await setGroupRate(group.id, { ...form, valid_to: form.valid_to || null }); toast.success('Agreed rate saved'); onOpenChange(false); onSaved() }
    catch (err) { const fe = fieldErrors(err); setErrors(fe); if (!Object.keys(fe).length || fe._form) toast.error(fe._form || errorMessage(err)) }
  }
  if (!group) return null
  const std = services.find((s) => String(s.id) === String(form.service))
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Agreed group rate" description="Applies to bookings made for this group on dates inside the window. Existing bookings never change." size="sm"
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="rate-form">Save rate</Button></>}>
      <form id="rate-form" onSubmit={submit} className="space-y-4">
        <Field label="Service" error={errors.service} required><Select value={form.service} onChange={(e) => setForm({ ...form, service: e.target.value })} placeholder="Choose" options={services.map((s) => ({ value: s.id, label: s.name }))} /></Field>
        <Field label="Agreed price per unit" error={errors.unit_price} hint={std ? `List price ${formatINR(std.unit_price)}` : undefined} required><Input type="number" min="0" step="0.01" value={form.unit_price} onChange={(e) => setForm({ ...form, unit_price: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Valid from" error={errors.valid_from} required><Input type="date" value={form.valid_from} onChange={(e) => setForm({ ...form, valid_from: e.target.value })} /></Field>
          <Field label="Valid to" error={errors.valid_to}><Input type="date" value={form.valid_to} onChange={(e) => setForm({ ...form, valid_to: e.target.value })} /></Field>
        </div>
        {errors._form && <p role="alert" className="text-sm text-danger">{errors._form}</p>}
      </form>
    </Dialog>
  )
}

function BookDialog({ group, services, open, onOpenChange, onSaved }) {
  const [service, setService] = useState('')
  const [date, setDate] = useState('')
  const [qty, setQty] = useState({})
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(null)
  if (!group) return null
  const rate = group.rates.find((r) => String(r.service) === String(service) && (!date || (r.valid_from <= date && (!r.valid_to || r.valid_to >= date))))
  const items = group.members.filter((m) => Number(qty[m.id]) > 0).map((m) => ({ farmer: m.id, quantity: qty[m.id] }))
  const submit = async (e) => {
    e.preventDefault(); setSaving(true)
    try { const res = await bookForGroup(group.id, { service, requested_date: date, items }); setDone(res); toast.success(`${res.bookings.length} bookings created`); onSaved() }
    catch (err) { toast.error(errorMessage(err)) } finally { setSaving(false) }
  }
  const close = (o) => { onOpenChange(o); if (!o) { setDone(null); setQty({}) } }
  return (
    <Dialog open={open} onOpenChange={close} title={`Book for ${group.name}`} description="One booking per member. Leave a quantity empty to skip that member." size="lg"
      footer={done ? <Button onClick={() => close(false)}>Done</Button> : <><Button variant="secondary" onClick={() => close(false)}>Cancel</Button><Button type="submit" form="book-form" loading={saving} disabled={!service || !date || !items.length}>Create {items.length || ''} bookings</Button></>}>
      {done ? (
        <div className="space-y-2">
          {done.group_rate_applied ? <Badge tone="success">Group rate {formatINR(done.group_rate_applied.unit_price)} applied</Badge> : <Badge>List price applied</Badge>}
          <ul className="divide-y divide-stone-200 rounded-md border border-stone-200">{done.bookings.map((b) => <li key={b.id} className="flex justify-between gap-2 px-3 py-2 text-sm"><span><span className="num font-semibold">{b.reference}</span> {b.farmer_name}</span><span className="num">{formatINR(b.estimated_amount)}</span></li>)}</ul>
        </div>
      ) : (
        <form id="book-form" onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Service" required><Select value={service} onChange={(e) => setService(e.target.value)} placeholder="Choose" options={services.map((s) => ({ value: s.id, label: `${s.name} (${s.billing_unit_label})` }))} /></Field>
            <Field label="Date" required><Input type="date" min={todayISO()} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          </div>
          {service && <p className="text-sm text-ink-muted">{rate ? <>Agreed group rate <strong className="num text-ink">{formatINR(rate.unit_price)}</strong> (list {formatINR(rate.standard_price)})</> : 'No agreed rate for this date: list price applies.'}</p>}
          <ul className="grid gap-2 sm:grid-cols-2">
            {group.members.map((m) => (
              <li key={m.id} className="flex items-center gap-2 rounded-md border border-stone-200 bg-white px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-sm">{m.name}</span>
                <Input aria-label={`Quantity for ${m.name}`} className="w-24" type="number" min="0" step="0.5" inputMode="decimal" placeholder="Qty" value={qty[m.id] ?? ''} onChange={(e) => setQty({ ...qty, [m.id]: e.target.value })} />
              </li>
            ))}
          </ul>
        </form>
      )}
    </Dialog>
  )
}

export function GroupsPanel({ villages, services }) {
  const { data, loading, error, reload } = useAsync(() => listGroups({ page_size: 50 }), [])
  const [creating, setCreating] = useState(false)
  const [members, setMembers] = useState(null)
  const [rate, setRate] = useState(null)
  const [book, setBook] = useState(null)
  const groups = data?.results ?? []
  const fresh = (g) => groups.find((x) => x.id === g?.id) || g

  return (
    <>
      <div className="mb-3 flex justify-end"><Button variant="accent" icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>New group</Button></div>
      {loading && !data ? <Panel flush><SkeletonRows /></Panel> : error ? <ErrorState message={error} onRetry={reload} /> : groups.length === 0 ? (
        <Panel><EmptyState icon={Users} title="No farmer groups yet" description="Groups let a village representative book for many farmers at an agreed rate." action={<Button onClick={() => setCreating(true)}>New group</Button>} /></Panel>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {groups.map((g) => {
            const active = g.rates.filter((r) => r.valid_from <= todayISO() && (!r.valid_to || r.valid_to >= todayISO()))
            return (
              <li key={g.id}><Panel className="h-full">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><h3 className="truncate font-display text-base font-bold">{g.name}</h3>
                    <p className="text-xs text-ink-muted">{g.village_name} - {g.member_count} members{g.representative_name ? ` - rep. ${g.representative_name}` : ''}</p></div>
                  <Badge tone={g.is_active ? 'brand' : 'neutral'}>{g.is_active ? 'Active' : 'Inactive'}</Badge>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">{g.members.slice(0, 6).map((m) => <span key={m.id} className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs text-ink-soft">{m.name}</span>)}{g.members.length > 6 && <span className="text-xs text-ink-muted">+{g.members.length - 6} more</span>}</div>
                <div className="mt-3 space-y-1 border-t border-stone-200 pt-3 text-sm">
                  {g.rates.length === 0 ? <p className="text-ink-muted">No agreed rates: list prices apply.</p> : g.rates.map((r) => (
                    <p key={r.id} className="flex flex-wrap justify-between gap-x-3"><span>{r.service_name}</span>
                      <span className="num"><strong>{formatINR(r.unit_price)}</strong> <span className="text-xs text-ink-muted">(list {formatINR(r.standard_price)}) {formatDate(r.valid_from)}{r.valid_to ? ` to ${formatDate(r.valid_to)}` : ' onward'}{active.includes(r) ? '' : ' - not active today'}</span></span></p>
                  ))}
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button size="sm" disabled={!g.is_active || !g.members.length} onClick={() => setBook(g)}>Book for group</Button>
                  <Button size="sm" variant="secondary" icon={<Users className="h-3.5 w-3.5" />} onClick={() => setMembers(g)}>Members</Button>
                  <Button size="sm" variant="secondary" icon={<Tags className="h-3.5 w-3.5" />} onClick={() => setRate(g)}>Agreed rate</Button>
                </div>
              </Panel></li>
            )
          })}
        </ul>
      )}
      <GroupFormDialog open={creating} onOpenChange={setCreating} villages={villages ?? []} onSaved={reload} />
      <MembersDialog group={fresh(members)} open={!!members} onOpenChange={(o) => !o && setMembers(null)} onChanged={() => reload({ silent: true })} />
      <RateDialog group={rate} services={services ?? []} open={!!rate} onOpenChange={(o) => !o && setRate(null)} onSaved={() => reload({ silent: true })} />
      <BookDialog key={book?.id} group={fresh(book)} services={services ?? []} open={!!book} onOpenChange={(o) => !o && setBook(null)} onSaved={() => reload({ silent: true })} />
    </>
  )
}
