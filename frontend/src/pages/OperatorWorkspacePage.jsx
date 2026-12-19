import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { CalendarClock, ClipboardList, LogOut, Sprout } from 'lucide-react'
import { useAuth } from '../services/auth'
import { clearAllFieldData, openDb, purgeOtherUsers } from '../offline/db'
import { flush, recoverQueue, refreshJobs, useCachedJobs, useMeta, useOnline, useQueue, useSyncing } from '../offline/queue'
import { OperatorShell } from '../components/operator/OperatorShell'
import { JobCard } from '../components/operator/JobCard'
import { JobFlow } from '../components/operator/JobFlow'
import { SyncPanel } from '../components/operator/SyncPanel'
import { BigButton } from '../components/operator/common'
import { jobStage } from '../components/operator/jobState'
import { formatDate, todayISO } from '../utils/format'
import { setPreferences, usePreferences } from '../hooks/usePreferences'

export default function OperatorWorkspacePage() {
  const { user, logout } = useAuth()
  const [params, setParams] = useSearchParams()
  const userId = user?.id
  const isOperator = user?.role === 'operator' && user?.operator_id

  if (!isOperator) return <NotAnOperator user={user} />
  return <Workspace userId={userId} user={user} params={params} setParams={setParams} logout={logout} />
}

function NotAnOperator({ user }) {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-canvas p-6 text-center">
      <Sprout className="h-12 w-12 text-forest" aria-hidden />
      <h1 className="font-display text-2xl font-extrabold tracking-tight">Field workspace is for operators</h1>
      <p className="max-w-sm text-base text-ink-soft">
        {user?.role === 'manager' ? 'You are signed in as a manager. Sign in with an operator account to use the phone workspace.' : 'This account is not linked to an operator profile. Ask the office to link it.'}
      </p>
      <Link to="/" className="rounded-xl bg-forest px-5 py-3 font-bold text-white">Back to dashboard</Link>
    </div>
  )
}

function Workspace({ userId, user, params, setParams, logout }) {
  const online = useOnline()
  const syncing = useSyncing()
  const [ready, setReady] = useState(false)
  const [loadError, setLoadError] = useState('')
  const tab = params.get('tab') || 'jobs'
  const jobId = Number(params.get('job')) || null

  // Open this user's private database, remove any other account's data, resume interrupted syncs.
  useEffect(() => {
    let alive = true
    ;(async () => {
      openDb(userId)
      await purgeOtherUsers(userId)
      await recoverQueue(userId)
      if (alive) setReady(true)
    })()
    return () => { alive = false }
  }, [userId])

  const jobs = useCachedJobs(ready ? userId : null)
  const queue = useQueue(ready ? userId : null)
  const lastSynced = useMeta(ready ? userId : null, 'jobs_synced_at')

  const load = useCallback(async () => {
    try { await flush(userId); await refreshJobs(userId); setLoadError('') } catch (err) {
      setLoadError(navigator.onLine ? 'Could not load jobs from the server.' : '')
    }
  }, [userId])

  useEffect(() => { if (ready && online) load() }, [ready, online, load])
  useEffect(() => {
    if (!ready) return undefined
    const t = setInterval(() => { if (navigator.onLine) { flush(userId); } }, 20000)
    return () => clearInterval(t)
  }, [ready, userId])

  const setTab = (t) => setParams(t === 'jobs' ? {} : { tab: t })
  const openJob = (id) => setParams({ job: id })
  const open = (jobs || []).find((j) => j.id === jobId)

  const pendingByJob = useMemo(() => {
    const m = {}
    queue.filter((o) => o.status === 'pending' || o.status === 'syncing').forEach((o) => { m[o.booking_id] = (m[o.booking_id] || 0) + 1 })
    return m
  }, [queue])
  const pendingCount = queue.filter((o) => o.status === 'pending' || o.status === 'syncing').length
  const attentionCount = queue.filter((o) => o.status === 'failed' || o.status === 'conflict').length

  const operatorName = useMeta(ready ? userId : null, 'operator') || user.full_name || user.username

  return (
    <OperatorShell operatorName={operatorName} online={online} syncing={syncing} pendingCount={pendingCount} attentionCount={attentionCount} tab={tab} onTab={setTab}>
      {!ready || jobs === null ? <Loading /> : tab === 'sync' ? (
        <SyncPanel userId={userId} queue={queue} jobs={jobs} online={online} syncing={syncing} lastSynced={lastSynced} />
      ) : tab === 'me' ? (
        <Profile user={user} name={operatorName} queue={queue} pendingCount={pendingCount} online={online} logout={logout} />
      ) : open ? (
        <JobFlow key={open.id} job={open} userId={userId} pending={pendingByJob[open.id] || 0} onBack={() => setParams({})} />
      ) : (
        <Home jobs={jobs} pendingByJob={pendingByJob} onOpen={openJob} online={online} loadError={loadError} onRetry={load} jobMissing={jobId} />
      )}
    </OperatorShell>
  )
}

function Loading() {
  return <div className="space-y-3" aria-busy="true" aria-label="Loading jobs">{[0, 1, 2].map((i) => <div key={i} className="h-36 animate-pulse rounded-2xl bg-stone-200" />)}</div>
}

function Home({ jobs, pendingByJob, onOpen, online, loadError, onRetry, jobMissing }) {
  const today = todayISO()
  const day = (j) => (j.scheduled_start || '').slice(0, 10)
  const isToday = (j) => new Date(j.scheduled_start).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) === today
  const active = jobs.filter((j) => jobStage(j) !== 'done')
  const doneToday = jobs.filter((j) => jobStage(j) === 'done')
  const todays = active.filter((j) => j.status === 'in_progress' || isToday(j))
  const upcoming = active.filter((j) => !todays.includes(j))
  void day

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <p className="micro-label text-ink-muted">{formatDate(new Date())}</p>
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-ink">Today's jobs <span className="text-forest-400">/ आज का काम</span></h1>
      </div>
      {jobMissing && !jobs.some((j) => j.id === jobMissing) && <p role="alert" className="rounded-xl bg-warning-soft p-3 text-base font-semibold text-warning">That job is not in your list.</p>}
      {loadError && (
        <div role="alert" className="rounded-xl bg-danger-soft p-3 text-base font-semibold text-danger">{loadError}
          <BigButton tone="light" className="mt-2 !min-h-[2.75rem] !text-base" onClick={onRetry}>Try again</BigButton></div>
      )}
      <JobGroup icon={ClipboardList} title="Today" empty={jobs.length ? 'No jobs left for today.' : online ? 'No jobs assigned to you right now.' : 'No jobs saved on this phone yet. Connect once to download your jobs.'} jobs={todays} pendingByJob={pendingByJob} onOpen={onOpen} />
      {upcoming.length > 0 && <JobGroup icon={CalendarClock} title="Upcoming" jobs={upcoming} pendingByJob={pendingByJob} onOpen={onOpen} compact />}
      {doneToday.length > 0 && <JobGroup icon={ClipboardList} title="Finished recently" jobs={doneToday} pendingByJob={pendingByJob} onOpen={onOpen} compact />}
    </div>
  )
}

function JobGroup({ icon: Icon, title, jobs, empty, pendingByJob, onOpen, compact }) {
  return (
    <section aria-label={title}>
      <h2 className="mb-2 flex items-center gap-2 font-display text-lg font-extrabold text-ink"><Icon className="h-5 w-5 text-forest" aria-hidden />{title} <span className="num text-ink-muted">({jobs.length})</span></h2>
      {jobs.length ? <div className="space-y-3">{jobs.map((j) => <JobCard key={j.id} job={j} compact={compact} pending={pendingByJob[j.id] || 0} onOpen={() => onOpen(j.id)} />)}</div>
        : <p className="rounded-2xl border-2 border-dashed border-stone-300 p-5 text-center text-base text-ink-muted">{empty}</p>}
    </section>
  )
}

function LanguageChoice() {
  const { language } = usePreferences()
  return (
    <section className="rounded-2xl border-2 border-stone-200 bg-white p-4">
      <p className="micro-label text-ink-muted">Button language / भाषा</p>
      <div role="radiogroup" aria-label="Which language leads on buttons" className="mt-2 grid grid-cols-2 gap-2">
        {[['en', 'English first'], ['hi', 'हिन्दी पहले']].map(([v, label]) => (
          <button key={v} type="button" role="radio" aria-checked={language === v} onClick={() => setPreferences({ language: v })}
            className={`min-h-[3rem] rounded-xl border-2 text-base font-bold ${language === v ? 'border-forest bg-forest text-white' : 'border-stone-300 bg-white text-ink'}`}>{label}</button>
        ))}
      </div>
    </section>
  )
}

function Profile({ user, name, queue, pendingCount, online, logout }) {
  const unsent = queue.filter((o) => o.status !== 'synced').length
  const signOut = async () => {
    if (unsent > 0 && !window.confirm(`${unsent} entr${unsent > 1 ? 'ies are' : 'y is'} not sent to the office yet. Signing out will DELETE them from this phone. Sign out anyway?`)) return
    await clearAllFieldData()
    logout()
    window.location.assign('/login')
  }
  return (
    <div className="space-y-4 animate-fade-in">
      <section className="rounded-2xl border-2 border-stone-200 bg-white p-4">
        <p className="micro-label text-ink-muted">Signed in</p>
        <h1 className="font-display text-2xl font-extrabold tracking-tight">{typeof name === 'string' ? name : user.username}</h1>
        <p className="text-base text-ink-soft">@{user.username} · Operator</p>
      </section>
      {unsent > 0 && <p role="alert" className="rounded-xl bg-warning-soft p-3 text-base font-semibold text-warning">{unsent} entr{unsent > 1 ? 'ies' : 'y'} not sent yet{online ? '. Open Sync and press Sync now before signing out.' : '. Connect to the internet and sync before signing out.'}</p>}
      <LanguageChoice />
      <BigButton tone="light" onClick={signOut} icon={LogOut}>Sign out / साइन आउट</BigButton>
      <p className="text-center text-sm text-ink-muted">Your jobs are stored privately on this phone for offline use and removed when you sign out. Pending: {pendingCount}.</p>
    </div>
  )
}
