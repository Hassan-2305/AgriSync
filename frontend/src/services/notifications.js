import { api, unwrap } from './api'

/**
 * Notification centre feed, read from the Action Centre API (analytics app).
 * A missing API (404 / not deployed) is NOT an error: it resolves to { available: false } so the bell shows a calm empty state.
 */
const soft = async (promise) => {
  try { return { available: true, ...(await unwrap(promise)) } } catch (err) {
    const s = err?.response?.status
    if (s === 404 || s === 501) return { available: false }
    throw err
  }
}

/** -> { available, open, by_severity: { critical, high, medium, low }, acknowledged, snoozed } */
export const getActionSummary = () => soft(api.get('/actions/summary/'))

/** -> { available, results: [{ key, severity, title, explanation, link, type_label, timestamp }], total } (client slices to `limit`) */
export const listOpenActions = async (limit = 6) => {
  const data = await soft(api.get('/actions/', { params: { status: 'open', limit } }))
  return data.available ? { ...data, results: (data.results ?? []).slice(0, limit) } : data
}
