import { useState } from 'react'
import { ClipboardCheck, Smartphone } from 'lucide-react'
import { Button, EmptyState, ErrorState, KpiStat, PageHeader, Panel, SkeletonRows, Tabs } from '../components/ui'
import { ReviewJobCard } from '../components/review/ReviewJobCard'
import { ReviewDrawer } from '../components/review/ReviewDrawer'
import { ConflictList } from '../components/review/ConflictList'
import { useAsync } from '../hooks/useAsync'
import { listReviewExecutions, listSyncConflicts } from '../services/review'
import { cn } from '../utils/cn'

const PAGE_SIZE = 50

/**
 * Manager review queue. Two sources, both real API data:
 *   - fieldwork/executions/ (needs_review=true): finished jobs whose recorded area/hours the office must confirm -> verify
 *   - fieldwork/sync-conflicts/: offline phone entries the server could not apply -> mark reviewed
 */
export default function ReviewQueuePage() {
  const [tab, setTab] = useState('jobs')
  const [scope, setScope] = useState('pending') // pending | verified
  const [showReviewed, setShowReviewed] = useState(false)
  const [openId, setOpenId] = useState(null)

  const pending = useAsync(() => listReviewExecutions({ needs_review: true, page_size: PAGE_SIZE }), [])
  const verified = useAsync(() => listReviewExecutions({ status: 'verified', page_size: 20 }), [], { enabled: tab === 'jobs' && scope === 'verified' })
  const conflicts = useAsync(() => listSyncConflicts(showReviewed ? { all: 1 } : undefined), [showReviewed])
  const openConflicts = useAsync(() => listSyncConflicts(), [])

  const pendingRows = pending.data?.results ?? []
  const jobsShown = scope === 'pending' ? pending : verified
  const jobRows = jobsShown.data?.results ?? []
  const selected = [...pendingRows, ...(verified.data?.results ?? [])].find((e) => e.id === openId) ?? null
  const reloadAll = () => { pending.reload({ silent: true }); verified.reload({ silent: true }); conflicts.reload({ silent: true }); openConflicts.reload({ silent: true }) }
  const nOpenConflicts = openConflicts.data?.length

  const tabs = [
    { value: 'jobs', label: 'Jobs to confirm', count: pending.data?.count },
    { value: 'conflicts', label: 'Offline conflicts', count: nOpenConflicts },
  ]

  return (
    <>
      <PageHeader
        eyebrow="Field operations" title="Review queue"
        description="Where the office decides. Finished jobs whose recorded quantity needs your confirmation before billing, and phone entries that could not be applied."
      />

      <div className="mb-6 grid grid-cols-2 gap-4 sm:max-w-xl">
        <Panel><KpiStat label="Jobs to confirm" loading={pending.loading && !pending.data} value={pending.data?.count ?? 0} tone={pending.data?.count ? 'warning' : 'success'} hint={pending.data?.count ? 'Billing waits for you' : 'All caught up'} /></Panel>
        <Panel><KpiStat label="Offline conflicts" loading={openConflicts.loading && !openConflicts.data} value={nOpenConflicts ?? 0} tone={nOpenConflicts ? 'warning' : 'success'} hint={nOpenConflicts ? 'Not applied to any job' : 'Nothing to look at'} /></Panel>
      </div>

      <Tabs tabs={tabs} value={tab} onChange={setTab} className="mb-5" />

      {tab === 'jobs' && (
        <section aria-label="Jobs to confirm" className="space-y-4">
          <div role="group" aria-label="Show" className="inline-flex gap-1 rounded-lg border border-stone-200 bg-white p-1">
            {[['pending', 'Needs decision'], ['verified', 'Recently verified']].map(([k, label]) => (
              <button key={k} type="button" aria-pressed={scope === k} onClick={() => setScope(k)}
                className={cn('h-9 rounded-md px-3.5 text-sm font-semibold transition-colors duration-150', scope === k ? 'bg-forest text-white' : 'text-ink-soft hover:bg-stone-100')}>{label}</button>
            ))}
          </div>
          {jobsShown.error ? <ErrorState message={jobsShown.error} onRetry={jobsShown.reload} />
            : jobsShown.loading && !jobsShown.data ? <Panel><SkeletonRows rows={4} /></Panel>
            : jobRows.length === 0 ? (
              <Panel flush><EmptyState icon={ClipboardCheck} title={scope === 'pending' ? 'Nothing waiting for your decision' : 'No verified jobs yet'}
                description={scope === 'pending' ? 'When an operator finishes a job and the recorded area differs a lot from the booking, it lands here before it is billed.' : 'Jobs you confirm here will be listed.'} /></Panel>
            ) : (
              <ul className="space-y-3">{jobRows.map((e) => <ReviewJobCard key={e.id} execution={e} onOpen={(x) => setOpenId(x.id)} />)}</ul>
            )}
          {scope === 'pending' && pending.data?.count > PAGE_SIZE && <p className="text-xs text-ink-muted">Showing the first {PAGE_SIZE} of {pending.data.count}.</p>}
        </section>
      )}

      {tab === 'conflicts' && (
        <section aria-label="Offline conflicts" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-2xl text-sm text-ink-muted">Entries from operators' phones that arrived after the office had already closed or verified the job. They were kept, never applied.</p>
            <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-semibold text-ink-soft">
              <input type="checkbox" checked={showReviewed} onChange={(e) => setShowReviewed(e.target.checked)} className="h-4 w-4 accent-forest" />Show reviewed
            </label>
          </div>
          {conflicts.error ? <ErrorState message={conflicts.error} onRetry={conflicts.reload} />
            : conflicts.loading && !conflicts.data ? <Panel><SkeletonRows rows={3} /></Panel>
            : (conflicts.data ?? []).length === 0 ? (
              <Panel flush><EmptyState icon={Smartphone} title="No offline conflicts" description="When a phone replays an entry for a job that changed meanwhile, it is kept here instead of being lost or silently applied." action={showReviewed ? undefined : <Button variant="secondary" onClick={() => setShowReviewed(true)}>Show reviewed ones</Button>} /></Panel>
            ) : <ConflictList rows={conflicts.data} onChanged={reloadAll} />}
        </section>
      )}

      <ReviewDrawer execution={selected} open={!!selected} onOpenChange={(o) => !o && setOpenId(null)} onDone={reloadAll} />
    </>
  )
}
