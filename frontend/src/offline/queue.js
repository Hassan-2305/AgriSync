import { liveQuery } from 'dexie'
import { useEffect, useState } from 'react'
import { fetchMyJobs, syncOperations } from '../services/fieldwork'
import { openDb } from './db'
import { applyLocal } from './localState'

/**
 * Pending-operations queue.  op = { op_id (uuid), type, booking_id, timestamp, payload,
 *   status: pending | syncing | synced | failed | conflict, retries, last_error, retryable }
 * Every operator action - online or offline - goes through enqueue(): same code path, same idempotent server endpoint.
 */
const BATCH = 25
const MAX_RETRIES = 5
const KEEP_SYNCED = 15
const MAX_PENDING_PHOTOS = 30
const emitter = new EventTarget()
let flushing = null

const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
  const r = (Math.random() * 16) | 0
  return (c === 'x' ? r : (r & 3) | 8).toString(16)
}))

export async function enqueue(userId, { type, booking_id, payload = {} }) {
  const db = openDb(userId)
  if (type === 'photo' || payload.photo_data || payload.receipt_data) {
    const photos = await db.queue.where('status').anyOf('pending', 'failed', 'syncing').filter((o) => o.payload?.image_data || o.payload?.photo_data || o.payload?.receipt_data).count()
    if (photos >= MAX_PENDING_PHOTOS) throw new Error('Too many photos are waiting to upload. Connect to the internet to sync first.')
  }
  const op = { op_id: uuid(), type, booking_id, timestamp: new Date().toISOString(), payload, status: 'pending', retries: 0, last_error: null, retryable: true }
  await db.transaction('rw', db.queue, db.jobs, async () => {
    await db.queue.add(op)
    const job = await db.jobs.get(booking_id)
    if (job) await db.jobs.put(applyLocal(job, op))
  })
  emitter.dispatchEvent(new Event('queued'))
  if (navigator.onLine) flush(userId)
  return op
}

export function flush(userId) {
  if (flushing) return flushing
  flushing = doFlush(userId).finally(() => { flushing = null })
  return flushing
}

async function doFlush(userId) {
  const db = openDb(userId)
  if (!navigator.onLine) return { skipped: 'offline' }
  let sent = 0
  for (;;) {
    const ready = (await db.queue.where('status').equals('pending').toArray()).sort((a, b) => a.timestamp.localeCompare(b.timestamp)).slice(0, BATCH)
    if (!ready.length) break
    await db.queue.bulkPut(ready.map((o) => ({ ...o, status: 'syncing' })))
    try {
      const res = await syncOperations(ready.map(({ op_id, type, booking_id, timestamp, payload }) => ({ op_id, type, booking_id, timestamp, payload })))
      const byId = Object.fromEntries(res.results.map((r) => [r.op_id, r]))
      await db.transaction('rw', db.queue, db.jobs, async () => {
        for (const op of ready) {
          const r = byId[op.op_id]
          if (!r) { await db.queue.put({ ...op, status: 'pending', last_error: 'No answer from server for this entry.' }); continue }
          if (r.status === 'applied') await db.queue.put({ ...op, status: 'synced', last_error: null, synced_at: new Date().toISOString(), payload: stripBlobs(op.payload) })
          else if (r.status === 'conflict') await db.queue.put({ ...op, status: 'conflict', last_error: r.message, code: r.code, retryable: false })
          else if (r.status === 'rejected') await db.queue.put({ ...op, status: 'failed', last_error: r.message, code: r.code, retryable: false })
          else await bumpRetry(db, op, r.message)
        }
        // Replace cached jobs with the server's version unless more local work is still queued for them.
        for (const job of res.jobs || []) {
          const open = await db.queue.where('booking_id').equals(job.id).filter((o) => ['pending', 'syncing', 'failed'].includes(o.status) && o.retryable !== false).count()
          if (!open) await db.jobs.put(job)
        }
      })
      sent += ready.length
    } catch (err) {
      await db.transaction('rw', db.queue, async () => { for (const op of ready) await bumpRetry(db, op, err?.response?.data?.error?.message || 'Could not reach the server.') })
      break
    }
  }
  await prune(db)
  emitter.dispatchEvent(new Event('flushed'))
  return { sent }
}

async function bumpRetry(db, op, message) {
  const retries = (op.retries || 0) + 1
  await db.queue.put({ ...op, retries, last_error: message, status: retries >= MAX_RETRIES ? 'failed' : 'pending', retryable: true })
}

const stripBlobs = (payload = {}) => Object.fromEntries(Object.entries(payload).map(([k, v]) => [k, k.endsWith('_data') ? '[sent]' : v]))

async function prune(db) {
  const synced = (await db.queue.where('status').equals('synced').toArray()).sort((a, b) => b.synced_at.localeCompare(a.synced_at))
  if (synced.length > KEEP_SYNCED) await db.queue.bulkDelete(synced.slice(KEEP_SYNCED).map((o) => o.op_id))
}

export async function retryOp(userId, opId) {
  const db = openDb(userId)
  const op = await db.queue.get(opId)
  if (op && op.retryable !== false) await db.queue.put({ ...op, status: 'pending', retries: 0 })
  return flush(userId)
}

/** Explicit, user-confirmed removal of an entry the server rejected / that conflicted. Never automatic. */
export async function dismissOp(userId, opId) { await openDb(userId).queue.delete(opId) }

/** Pull the server's view of my jobs into the local cache (skips jobs that still have local, unsynced work). */
export async function refreshJobs(userId) {
  const db = openDb(userId)
  const data = await fetchMyJobs(userId)
  await db.transaction('rw', db.jobs, db.queue, db.meta, async () => {
    const open = new Set((await db.queue.where('status').anyOf('pending', 'syncing', 'failed').toArray()).filter((o) => o.retryable !== false).map((o) => o.booking_id))
    const fresh = new Set(data.results.map((j) => j.id))
    for (const job of data.results) if (!open.has(job.id)) await db.jobs.put(job)
    for (const id of await db.jobs.toCollection().primaryKeys()) if (!fresh.has(id) && !open.has(id)) await db.jobs.delete(id)
    await db.meta.put({ key: 'jobs_synced_at', value: data.generated_at })
    await db.meta.put({ key: 'operator', value: data.operator })
  })
  return data
}

// ---------------- React hooks ----------------
function useLive(querier, deps, initial) {
  const [value, setValue] = useState(initial)
  useEffect(() => {
    const sub = liveQuery(querier).subscribe({ next: setValue, error: (e) => console.error('offline db', e) })
    return () => sub.unsubscribe()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return value
}

export const useCachedJobs = (userId) => useLive(() => (userId ? openDb(userId).jobs.toArray() : null), [userId], null)
export const useQueue = (userId) => useLive(async () => (userId ? await openDb(userId).queue.toArray() : []).sort((a, b) => a.timestamp.localeCompare(b.timestamp)), [userId], [])
export const useMeta = (userId, key) => useLive(async () => (userId ? (await openDb(userId).meta.get(key))?.value : undefined), [userId, key], undefined)

export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const up = () => setOnline(true)
    const down = () => setOnline(false)
    window.addEventListener('online', up); window.addEventListener('offline', down)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down) }
  }, [])
  return online
}

export function useSyncing() {
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const on = () => setBusy(!!flushing)
    emitter.addEventListener('queued', on); emitter.addEventListener('flushed', on)
    const t = setInterval(on, 600)
    return () => { emitter.removeEventListener('queued', on); emitter.removeEventListener('flushed', on); clearInterval(t) }
  }, [])
  return busy
}

/** Called when the workspace opens: an interrupted sync (tab closed mid-request) must not leave entries stuck. */
export async function recoverQueue(userId) {
  const db = openDb(userId)
  const stuck = await db.queue.where('status').equals('syncing').toArray()
  if (stuck.length) await db.queue.bulkPut(stuck.map((o) => ({ ...o, status: 'pending' })))
}
