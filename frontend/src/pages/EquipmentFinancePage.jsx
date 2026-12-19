import { useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangle, CalendarClock, Check, Landmark, Plus } from 'lucide-react'
import { Badge, Button, EmptyState, ErrorState, PageHeader, Panel, Skeleton } from '../components/ui'
import { AdvanceDialog, AssetDialog, CLAIM_LABEL, ClaimDialog } from '../components/equipmentfinance/AssetDialogs'
import { useAsync } from '../hooks/useAsync'
import { getObligations, listAssets, markEmiPaid, setSubsidyDocument } from '../services/finance'
import { errorMessage } from '../utils/errors'
import { formatDate, formatDateTime, formatINR } from '../utils/format'
import { cn } from '../utils/cn'

const STEPS = ['draft', 'applied', 'under_review', 'approved', 'received']

function Stepper({ status }) {
  const rejected = status === 'rejected'
  const at = STEPS.indexOf(status)
  return (
    <ol className="flex items-center gap-1 overflow-x-auto py-1" aria-label="Claim progress">
      {STEPS.map((s, i) => (
        <li key={s} className="flex items-center gap-1">
          <span className={cn('whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold', rejected ? 'bg-stone-200 text-ink-faint' : i <= at ? 'bg-forest text-white' : 'bg-stone-200 text-ink-muted')} aria-current={i === at ? 'step' : undefined}>{CLAIM_LABEL[s]}</span>
          {i < STEPS.length - 1 && <span className={cn('h-0.5 w-3', i < at && !rejected ? 'bg-forest' : 'bg-stone-300')} aria-hidden />}
        </li>
      ))}
      {rejected && <Badge tone="danger">Rejected</Badge>}
    </ol>
  )
}

function EmiRow({ emi, onPaid }) {
  const [busy, setBusy] = useState(false)
  const pay = async () => { setBusy(true); try { await markEmiPaid(emi.id); toast.success('EMI marked paid'); onPaid() } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) } }
  return (
    <li className="flex items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0"><p className="truncate font-semibold">{emi.asset_name}</p><p className={cn('num text-xs', emi.status === 'overdue' ? 'font-bold text-danger' : 'text-ink-muted')}>EMI {emi.sequence} - {emi.status === 'overdue' ? 'was due' : 'due'} {formatDate(emi.due_date)}</p></div>
      <div className="flex items-center gap-3"><p className="num font-bold">{formatINR(emi.amount)}</p><Button size="sm" variant="secondary" loading={busy} onClick={pay}>Mark paid</Button></div>
    </li>
  )
}

export default function EquipmentFinancePage() {
  const assets = useAsync(listAssets)
  const obl = useAsync(() => getObligations(30))
  const [assetOpen, setAssetOpen] = useState(false)
  const [claimFor, setClaimFor] = useState(null)
  const [advance, setAdvance] = useState(null)
  const reload = () => { assets.reload({ silent: true }); obl.reload({ silent: true }) }
  const list = assets.data ?? []
  const claims = list.flatMap((a) => a.subsidy_claims.map((c) => ({ ...c, asset_name: a.name })))

  const toggleDoc = async (claim, doc) => {
    try { await setSubsidyDocument(claim.id, doc.name, !doc.received); reload() } catch (e) { toast.error(errorMessage(e)) }
  }

  return (
    <>
      <PageHeader eyebrow="Finance" title="Equipment finance" description="Loan EMIs coming due and subsidy claims in progress, so nothing falls through the cracks."
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setAssetOpen(true)}>Add machine / loan</Button>} />
      <div className="min-w-0 space-y-6">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="Due in the next 30 days" caption="Upcoming EMIs" flush>
            {obl.loading && !obl.data ? <Skeleton className="m-4 h-24" /> : obl.error ? <ErrorState message={obl.error} onRetry={obl.reload} /> : obl.data.upcoming.length === 0 ? <EmptyState icon={CalendarClock} title="No EMIs due soon" description="Nothing falls due in the next 30 days." /> : (
              <><ul className="divide-y divide-stone-200">{obl.data.upcoming.map((e) => <EmiRow key={e.id} emi={e} onPaid={reload} />)}</ul>
                <p className="num border-t border-stone-200 bg-stone-50 px-4 py-2 text-right text-sm font-bold">{formatINR(obl.data.upcoming_total)} total</p></>
            )}
          </Panel>
          <Panel title="Overdue EMIs" caption="Past their due date and not marked paid" flush className={obl.data?.overdue.length ? 'border-danger-border' : ''}>
            {obl.loading && !obl.data ? <Skeleton className="m-4 h-24" /> : obl.error ? <ErrorState message={obl.error} onRetry={obl.reload} /> : obl.data.overdue.length === 0 ? <EmptyState icon={Check} title="Nothing overdue" description="Every EMI due so far is marked paid." /> : (
              <><ul className="divide-y divide-stone-200">{obl.data.overdue.map((e) => <EmiRow key={e.id} emi={e} onPaid={reload} />)}</ul>
                <p className="num flex items-center justify-end gap-1.5 border-t border-stone-200 bg-danger-soft px-4 py-2 text-sm font-bold text-danger"><AlertTriangle className="h-4 w-4" aria-hidden />{formatINR(obl.data.overdue_total)} overdue</p></>
            )}
          </Panel>
        </div>

        <Panel title="Subsidy claims" caption="Example scheme and percentage for tracking only - verify eligibility and amount with the scheme authority.">
          {assets.loading && !assets.data ? <Skeleton className="h-40" /> : assets.error ? <ErrorState message={assets.error} onRetry={assets.reload} /> : claims.length === 0 ? <EmptyState title="No subsidy claims yet" description="Start a claim from a machine below to track its documents and status." /> : (
            <div className="space-y-5">
              {claims.map((c) => (
                <article key={c.id} className="rounded-lg border border-stone-200 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0"><p className="font-display text-lg font-bold">{c.asset_name}</p><p className="text-sm text-ink-muted">{c.scheme_name}{c.application_reference && <span className="num"> - Ref {c.application_reference}</span>}</p></div>
                    <div className="text-right"><p className="micro-label">{c.subsidy_percent}% example</p><p className="font-kpi num text-2xl">{formatINR(c.expected_amount)}</p><p className="num text-xs text-ink-muted">on {formatINR(c.eligible_cost)}{c.actual_received != null && <> - received <b className="text-success">{formatINR(c.actual_received)}</b></>}</p></div>
                  </div>
                  <div className="mt-3"><Stepper status={c.status} /></div>
                  <div className="mt-3 grid gap-4 md:grid-cols-2">
                    <div><p className="micro-label mb-1.5">Documents ({c.documents_received}/{c.documents_total} received)</p>
                      <div className="mb-2 h-2 overflow-hidden rounded-full bg-stone-200"><div className="h-full bg-leaf transition-[width] duration-200" style={{ width: `${c.documents_total ? (c.documents_received / c.documents_total) * 100 : 0}%` }} /></div>
                      <ul className="space-y-1">{c.documents.map((d) => (
                        <li key={d.name}><label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-stone-50"><input type="checkbox" className="h-4 w-4 accent-[#173D2D]" checked={d.received} onChange={() => toggleDoc(c, d)} /><span className={d.received ? 'text-ink' : 'text-ink-muted'}>{d.name}</span></label></li>))}</ul></div>
                    <div><p className="micro-label mb-1.5">History</p>
                      <ol className="space-y-1.5 border-l-2 border-stone-200 pl-3">{c.history.map((h) => <li key={h.id} className="text-xs"><b>{CLAIM_LABEL[h.to_status]}</b> <span className="num text-ink-muted">{formatDateTime(h.created_at)}</span>{h.note && <span className="block text-ink-muted">{h.note}</span>}</li>)}</ol></div>
                  </div>
                  {(c.status !== 'received') && <div className="mt-3"><Button size="sm" onClick={() => setAdvance(c)}>Update status</Button></div>}
                </article>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Machines and loans" flush>
          {assets.loading && !assets.data ? <Skeleton className="m-4 h-32" /> : list.length === 0 ? <EmptyState icon={Landmark} title="No machines recorded" description="Add a machine with its loan to see the EMI schedule." action={<Button onClick={() => setAssetOpen(true)}>Add machine / loan</Button>} /> : (
            <ul className="divide-y divide-stone-200">
              {list.map((a) => {
                const pct = a.emis.length ? (a.emis_paid / a.emis.length) * 100 : 0
                const next = a.emis.find((e) => e.status !== 'paid')
                return (
                  <li key={a.id} className="grid gap-3 px-4 py-4 md:grid-cols-[1fr_16rem] md:items-center">
                    <div className="min-w-0"><p className="font-semibold">{a.name}</p>
                      <p className="num text-xs text-ink-muted">Cost {formatINR(a.purchase_cost)}{Number(a.financed_amount) > 0 && ` - loan ${formatINR(a.financed_amount)}`}{a.lender && ` - ${a.lender}`}</p>
                      {a.emis.length > 0 && <p className="num mt-1 text-xs">{a.emis_paid} of {a.emis.length} EMIs paid - {formatINR(a.emi_amount)}/month{next && <> - next {formatDate(next.due_date)}</>}</p>}</div>
                    <div>{a.emis.length > 0 && <div className="h-2 overflow-hidden rounded-full bg-stone-200" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={`${a.name} EMI progress`}><div className="h-full bg-forest" style={{ width: `${pct}%` }} /></div>}
                      {a.emis.length > 0 && <p className="num mt-1 text-xs text-ink-muted">{formatINR(a.emi_total_remaining)} still to repay</p>}
                      {a.subsidy_claims.length === 0 && <Button size="sm" variant="secondary" className="mt-2" onClick={() => setClaimFor(a)}>Start subsidy claim</Button>}</div>
                  </li>
                )
              })}
            </ul>
          )}
        </Panel>
      </div>
      <AssetDialog open={assetOpen} onOpenChange={setAssetOpen} onSaved={reload} />
      <ClaimDialog open={!!claimFor} onOpenChange={(o) => !o && setClaimFor(null)} asset={claimFor} onSaved={reload} />
      <AdvanceDialog open={!!advance} onOpenChange={(o) => !o && setAdvance(null)} claim={advance} onSaved={reload} />
    </>
  )
}
