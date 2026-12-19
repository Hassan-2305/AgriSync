import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Boxes, PackagePlus, Plus, Search, Wrench } from 'lucide-react'
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, Panel, Skeleton, Table, TBody, Td, Th, THead, Tr } from '../ui'
import { useAsync } from '../../hooks/useAsync'
import { addStock, adjustPart, consumePart, createPart, listMovements, listParts } from '../../services/fleet'
import { errorMessage, fieldErrors } from '../../utils/errors'
import { formatINR } from '../../utils/format'
import { cn } from '../../utils/cn'
import { stamp } from './fleetMeta'

const ACTIONS = {
  add: { title: 'Add stock', label: 'Quantity received', cta: 'Add stock', fn: addStock },
  consume: { title: 'Use part', label: 'Quantity used', cta: 'Record use', fn: consumePart },
  adjust: { title: 'Stock-take correction', label: 'Counted on shelf', cta: 'Set count', fn: adjustPart },
}

function StockDialog({ state, onClose, onDone }) {
  const [qty, setQty] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  if (!state) return null
  const meta = ACTIONS[state.kind]
  const submit = async (e) => {
    e.preventDefault(); setSaving(true)
    try { await meta.fn(state.part.id, Number(qty), note); toast.success(`${meta.cta}: ${state.part.name}`); onClose(); onDone() }
    catch (err) { toast.error(errorMessage(err)) } finally { setSaving(false) }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="sm" title={meta.title} description={`${state.part.name} - ${state.part.stock} in stock`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="stock-form" loading={saving}>{meta.cta}</Button></>}>
      <form id="stock-form" onSubmit={submit} className="space-y-4">
        <Field label={meta.label} required><Input type="number" min={state.kind === 'adjust' ? 0 : 1} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} autoFocus /></Field>
        <Field label="Note (optional)"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </form>
    </Dialog>
  )
}

const NEW_PART = { name: '', sku: '', unit_cost: '', min_stock: '2', initial_stock: '0', supplier: '', compatible_equipment: [] }

function NewPartDialog({ open, onOpenChange, machines, onDone }) {
  const [f, setF] = useState(NEW_PART)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const submit = async (e) => {
    e.preventDefault(); setSaving(true); setErrors({})
    try {
      await createPart({ ...f, unit_cost: f.unit_cost || 0, min_stock: Number(f.min_stock), initial_stock: Number(f.initial_stock) })
      toast.success('Part added'); setF(NEW_PART); onOpenChange(false); onDone()
    } catch (err) { const fe = fieldErrors(err); setErrors(fe); if (!Object.keys(fe).length) toast.error(errorMessage(err)) } finally { setSaving(false) }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Add spare part" size="md"
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="part-form" loading={saving}>Add part</Button></>}>
      <form id="part-form" onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" error={errors.name} required><Input value={f.name} onChange={set('name')} /></Field>
          <Field label="SKU" error={errors.sku} required><Input value={f.sku} onChange={set('sku')} /></Field>
          <Field label="Unit cost" error={errors.unit_cost}><Input type="number" min="0" value={f.unit_cost} onChange={set('unit_cost')} /></Field>
          <Field label="Supplier"><Input value={f.supplier} onChange={set('supplier')} /></Field>
          <Field label="Opening stock"><Input type="number" min="0" value={f.initial_stock} onChange={set('initial_stock')} /></Field>
          <Field label="Reorder level" hint="Flagged low at or below this"><Input type="number" min="0" value={f.min_stock} onChange={set('min_stock')} /></Field>
        </div>
        <Field label="Fits these machines">
          <select multiple size={6} aria-label="Compatible machines" className="w-full rounded border border-stone-300 bg-white p-2 text-sm"
            value={f.compatible_equipment.map(String)} onChange={(e) => setF((x) => ({ ...x, compatible_equipment: [...e.target.selectedOptions].map((o) => Number(o.value)) }))}>
            {machines.map((m) => <option key={m.id} value={m.id}>{m.code} - {m.name}</option>)}
          </select>
        </Field>
      </form>
    </Dialog>
  )
}

export function PartsInventory({ machines, refreshKey, onChanged }) {
  const [search, setSearch] = useState('')
  const [lowOnly, setLowOnly] = useState(false)
  const [action, setAction] = useState(null)
  const [newOpen, setNewOpen] = useState(false)
  const { data, loading, error, reload } = useAsync(() => listParts(), [refreshKey])
  const moves = useAsync(() => listMovements(), [refreshKey])
  const parts = useMemo(() => data ?? [], [data])
  const low = parts.filter((p) => p.is_low)
  const visible = parts.filter((p) => (!lowOnly || p.is_low) && (!search || `${p.name} ${p.sku} ${p.supplier}`.toLowerCase().includes(search.toLowerCase())))
  const done = () => { reload({ silent: true }); moves.reload({ silent: true }); onChanged() }

  if (loading && !data) return <Skeleton className="h-96" />
  if (error) return <Panel><ErrorState message={error} onRetry={reload} /></Panel>

  const actions = (p) => (
    <div className="flex flex-wrap gap-1.5">
      <Button size="sm" variant="secondary" icon={<PackagePlus className="h-4 w-4" />} onClick={() => setAction({ kind: 'add', part: p })}>Add</Button>
      <Button size="sm" variant="ghost" icon={<Wrench className="h-4 w-4" />} disabled={p.stock === 0} onClick={() => setAction({ kind: 'consume', part: p })}>Use</Button>
      <Button size="sm" variant="ghost" onClick={() => setAction({ kind: 'adjust', part: p })}>Count</Button>
    </div>
  )
  const recent = (moves.data?.results ?? []).slice(0, 12)

  return (
    <div className="space-y-4">
      {low.length > 0 && (
        <div role="status" className="rounded-md border border-warning-border bg-warning-soft p-3 text-sm text-ink-soft">
          <b className="text-ink">{low.length} part{low.length > 1 ? 's' : ''} at or below reorder level:</b> {low.map((p) => `${p.name} (${p.stock}/${p.min_stock})`).join(', ')}
        </div>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
          <Input aria-label="Search parts" placeholder="Search name, SKU or supplier" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <label className="flex h-10 items-center gap-2 text-sm text-ink-soft"><input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} className="h-4 w-4 accent-forest" />Low stock only</label>
        <Button className="sm:ml-auto" icon={<Plus className="h-4 w-4" />} onClick={() => setNewOpen(true)}>Add part</Button>
      </div>

      {visible.length === 0 ? <Panel><EmptyState icon={Boxes} title="No parts match" description="Try a different search." /></Panel> : (
        <Panel flush>
          <div className="hidden md:block">
            <Table>
              <THead><Tr><Th>Part</Th><Th>Fits</Th><Th align="right">In stock</Th><Th align="right">Reorder at</Th><Th align="right">Unit cost</Th><Th>Actions</Th></Tr></THead>
              <TBody>
                {visible.map((p) => (
                  <Tr key={p.id}>
                    <Td><p className="font-semibold text-ink">{p.name}</p><p className="num text-xs text-ink-muted">{p.sku} - {p.supplier}</p></Td>
                    <Td><span className="line-clamp-2 max-w-[14rem] text-xs text-ink-muted">{p.compatible_codes.join(', ') || 'No machines linked'}</span></Td>
                    <Td numeric><span className={cn('font-bold', p.is_low && 'text-danger')}>{p.stock}</span> {p.is_low && <Badge tone="danger">{p.stock === 0 ? 'Out' : 'Low'}</Badge>}</Td>
                    <Td numeric>{p.min_stock}</Td><Td numeric>{formatINR(p.unit_cost)}</Td><Td>{actions(p)}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </div>
          <ul className="divide-y divide-stone-200 md:hidden">
            {visible.map((p) => (
              <li key={p.id} className="p-4">
                <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-semibold text-ink">{p.name}</p><p className="num text-xs text-ink-muted">{p.sku}</p></div>
                  <div className="text-right"><p className={cn('font-kpi text-xl leading-none', p.is_low && 'text-danger')}>{p.stock}</p><p className="text-[11px] text-ink-muted">reorder at {p.min_stock}</p></div></div>
                <div className="mt-3">{actions(p)}</div>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel title="Recent stock movements" caption="Every change is recorded" flush>
        {moves.loading && !moves.data ? <div className="p-4"><Skeleton className="h-24" /></div> : recent.length === 0 ? <p className="p-4 text-sm text-ink-muted">No movements yet.</p> : (
          <ul className="divide-y divide-stone-100">
            {recent.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2.5 text-sm">
                <span className={cn('num w-12 font-bold', m.quantity > 0 ? 'text-success' : 'text-danger')}>{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</span>
                <span className="min-w-0 flex-1 truncate text-ink">{m.part_name}</span>
                <span className="text-xs text-ink-muted">{m.order_reference ?? m.note}</span>
                <span className="num text-xs text-ink-muted">{stamp(m.timestamp)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <StockDialog key={action ? `${action.kind}${action.part.id}` : 'none'} state={action} onClose={() => setAction(null)} onDone={done} />
      <NewPartDialog open={newOpen} onOpenChange={setNewOpen} machines={machines} onDone={done} />
    </div>
  )
}
