import Dexie from 'dexie'

/**
 * One IndexedDB database PER signed-in user (kf_field_<userId>). Another account on the same phone can never read
 * it, and it is deleted on logout. Only the operator's own jobs live here - never manager/financial data.
 */
const PREFIX = 'kf_field_'
let current = null

export function openDb(userId) {
  if (!userId) throw new Error('openDb needs a user id')
  if (current && current.userId === userId) return current.db
  current?.db.close()
  const db = new Dexie(PREFIX + userId)
  db.version(1).stores({
    jobs: 'id',                                   // cached operator jobs (server shape + local overrides)
    queue: 'op_id, status, booking_id, timestamp', // pending-operations queue
    meta: 'key',
  })
  current = { userId, db }
  return db
}

export async function deleteUserDb(userId) {
  if (current && String(current.userId) === String(userId)) { current.db.close(); current = null }
  await Dexie.delete(PREFIX + userId)
}

/** Remove every field database except the given user's (account switch on a shared phone). */
export async function purgeOtherUsers(keepUserId) {
  try {
    const names = await Dexie.getDatabaseNames()
    await Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== PREFIX + keepUserId).map((n) => Dexie.delete(n)))
  } catch { /* getDatabaseNames is unsupported in a few browsers: per-user names still isolate data */ }
}

/** Logout / account switch: drop all local field data and the service worker's API cache. */
export async function clearAllFieldData() {
  current?.db.close(); current = null
  try {
    const names = await Dexie.getDatabaseNames()
    await Promise.all(names.filter((n) => n.startsWith(PREFIX)).map((n) => Dexie.delete(n)))
  } catch { /* ignore */ }
  try { navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_API_CACHE' }) } catch { /* ignore */ }
  try { await caches?.delete('kf-api-v1') } catch { /* ignore */ }
}
