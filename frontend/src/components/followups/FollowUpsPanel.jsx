import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { CalendarClock, CheckCircle2, Sprout, X } from 'lucide-react'
import { Badge, Button, Dialog, EmptyState, ErrorState, Input, KpiStat, Panel, SkeletonRows, Tabs, Textarea } from '../ui'
import { ResidueStrip } from './ResidueStrip'
import { useAsync } from '../../hooks/useAsync'
import { useDebounce } from '../../hooks/useDebounce'
import { confirmFollowUp, dismissFollowUp, followUpSummary, listFollowUps } from '../../services/followups'
import { formatDate, formatINR } from '../../utils/format'
import { errorMessage } from '../../utils/errors'

const TONE = { recommended: 'warning', confirmed: 'success', dismissed: 'neutral' }
const LABEL = { recommended: 'To decide', confirmed: 'Booked', dismissed: 'Dismissed' }

export function FollowUpsPanel({ onChanged }) {
  const [status, setStatus] = useState('recommended')
  const [search, setSearch] = useState('')
  const [reload, setReload] = useState(0)
  const [busy, setBusy] = useState(null)
  const [result, setResult] = useState(null) // confirm response -> result dialog
  const [dismissing, setDismissing] = useState(null)
  const [note, setNote] = useState('')
  const q = useDebounce(search)
  const navigate = useNavigate()

  const { data: summary } = useAsync(followUpSummary, [reload])
  const { data, loading, error, reload: retry } = useAsync(() => listFollowUps({ status: status || undefined, search: q || undefined, page_size: 50 }), [status, q, reload])
  const rows = data?.results ?? []
  const refresh = () => { setReload((n) => n + 1); onChanged?.() }

  const tabs = [
    { value: 'recommended', label: 'To decide', count: summary?.recommended },
    { value: 'confirmed', label: 'Booked', count: summary?.confirmed },
    { value: 'dismissed', label: 'Dismissed', count: summary?.dismissed },
    { value: '', label: 'All', count: summary?.total },
  ]

  const confirm = async (f) => {
    setBusy(f.id)
    try { setResult(await confirmFollowUp(f.id)); refresh() } catch (err) { toast.error(errorMessage(err)) } finally { setBusy(null) }
  }
  const dismiss = async () => {
    setBusy(dismissing.id)
    try { await dismissFollowUp(dismissing.id, note); toast.success('Follow-up dismissed'); setDismissing(null); setNote(''); refresh() }
    catch (err) { toast.error(errorMessage(err)) } finally { setBusy(null) }
  }

  return (
    <div className="space-y-4">
      <Panel title="Harvest to residue management" caption="Crop cycle">
        <p className="mb-3 max-w-3xl text-sm text-ink-soft">
          Every finished harvest should be followed by a straw reaper booking. Farmers caught burning stubble can lose Kisan Samman Nidhi and MSP sales for a year.
        </p>
        <ResidueStrip summary={summary} />
        <div className="mt-4 grid grid-cols-2 gap-4 border-t border-stone-200 pt-4 md:grid-cols-4">
          <KpiStat label="Acres harvested" value={summary ? Number(summary.acres_harvested).toFixed(1) : '-'} loading={!summary} />
          <KpiStat label="Residue work completed" value={summary ? `${Number(summary.acres_residue_completed).toFixed(1)} ac` : '-'} loading={!summary} />
          <KpiStat label="Coverage" value={summary ? `${summary.coverage_percent}%` : '-'} loading={!summary} hint="Completed straw-reaper acres / harvested acres" />
          <KpiStat label="Waiting for a decision" value={summary?.recommended ?? '-'} loading={!summary} tone={summary?.recommended ? 'warning' : undefined} />
        </div>
      </Panel>

      <Panel flush>
        <Tabs className="overflow-x-auto px-2" tabs={tabs} value={status} onChange={setStatus} />
        <div className="border-b border-stone-200 p-3">
          <Input aria-label="Search follow-ups" placeholder="Farmer, village, reference" value={search} onChange={(e) => setSearch(e.target.value)} className="md:w-72" />
        </div>
        {loading && !data ? <SkeletonRows rows={4} /> : error ? <ErrorState message={error} onRetry={retry} /> : rows.length === 0 ? (
          <EmptyState icon={Sprout} title="No follow-ups here" description="Recommendations appear automatically when a combine harvester job is completed." />
        ) : (
          <ul className="divide-y divide-stone-200">
            {rows.map((f) => (
              <li key={f.id} className="flex flex-col gap-3 p-4 md:flex-row md:items-center">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{f.farmer_name}</span>
                    <span className="text-sm text-ink-muted">- {f.village_name}</span>
                    <Badge tone={TONE[f.status]} dot>{LABEL[f.status]}</Badge>
                  </div>
                  <p className="num mt-1 text-sm text-ink-soft">
                    {f.service_name}: <b>{Number(f.recommended_quantity)} acres</b> on {formatDate(f.recommended_date)}
                    {f.field_name ? ` - ${f.field_name}` : ''} - after harvest {f.source_reference}
                  </p>
                  {f.status === 'confirmed' && <p className="mt-1 text-xs text-ink-muted">Booking <Link className="font-semibold text-forest-700 underline" to={`/bookings?booking=${f.created_booking}`}>{f.created_booking_reference}</Link></p>}
                  {f.status === 'dismissed' && f.note && <p className="mt-1 text-xs text-ink-muted">Note: {f.note}</p>}
                </div>
                {f.status === 'recommended' && (
                  <div className="flex gap-2">
                    <Button variant="accent" size="sm" loading={busy === f.id} onClick={() => confirm(f)} icon={<CheckCircle2 className="h-4 w-4" />}>Confirm booking</Button>
                    <Button variant="secondary" size="sm" disabled={busy === f.id} onClick={() => { setNote(''); setDismissing(f) }} icon={<X className="h-4 w-4" />}>Dismiss</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Dialog open={!!result} onOpenChange={(o) => !o && setResult(null)} title={result?.already_confirmed ? 'Already booked' : 'Straw reaper booking created'} size="sm"
        footer={<>
          <Button variant="secondary" onClick={() => setResult(null)}>Close</Button>
          <Button onClick={() => { const id = result.booking.id; setResult(null); navigate(`/bookings?booking=${id}`) }}>Open booking</Button>
        </>}>
        {result && (
          <div className="space-y-3 text-sm">
            <p><span className="num rounded-md bg-forest-50 px-2 py-0.5 font-mono font-bold text-forest-700 ring-1 ring-inset ring-forest-200">{result.booking.reference}</span>{' '}
              for {result.booking.farmer_name}: {Number(result.booking.quantity)} acres, {formatINR(result.booking.estimated_amount)} at {formatINR(result.booking.agreed_rate)}/acre.</p>
            {result.availability && <p className="flex items-start gap-2 rounded-md bg-stone-50 p-3 text-ink-soft"><CalendarClock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{result.availability}</p>}
          </div>
        )}
      </Dialog>

      <Dialog open={!!dismissing} onOpenChange={(o) => !o && setDismissing(null)} title="Dismiss follow-up" size="sm"
        description={dismissing ? `${dismissing.farmer_name}, ${Number(dismissing.recommended_quantity)} acres` : ''}
        footer={<>
          <Button variant="secondary" onClick={() => setDismissing(null)}>Keep</Button>
          <Button variant="danger" loading={busy === dismissing?.id} onClick={dismiss}>Dismiss</Button>
        </>}>
        <label className="micro-label" htmlFor="fu-note">Reason (optional)</label>
        <Textarea id="fu-note" value={note} maxLength={250} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Farmer already baled the straw" />
      </Dialog>
    </div>
  )
}
