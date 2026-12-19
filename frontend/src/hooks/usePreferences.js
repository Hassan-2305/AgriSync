import { useSyncExternalStore } from 'react'

/**
 * Per-browser UI preferences (localStorage, never sent to the server). Every field here changes real behaviour:
 *   density   'comfortable' | 'compact'  -> body.density-compact: tighter table rows and section spacing (index.css)
 *   language  'en' | 'hi'                -> which language leads in the operator workspace's bilingual labels (<Bi/>)
 *   motion    'system' | 'reduce'        -> 'reduce' forces body.reduce-motion (same rules as prefers-reduced-motion)
 *   landing   a nav path                 -> where "/" sends you once per browser session
 */
const KEY = 'kf_prefs'
export const DEFAULT_PREFS = { density: 'comfortable', language: 'en', motion: 'system', landing: '/' }

const read = () => {
  try { return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return { ...DEFAULT_PREFS } }
}
let current = read()
const listeners = new Set()

export function applyPreferences(p = current) {
  if (typeof document === 'undefined') return
  document.body.classList.toggle('density-compact', p.density === 'compact')
  document.body.classList.toggle('reduce-motion', p.motion === 'reduce')
  document.documentElement.lang = 'en'
}

export function setPreferences(patch) {
  current = { ...current, ...patch }
  try { localStorage.setItem(KEY, JSON.stringify(current)) } catch { /* storage may be unavailable */ }
  applyPreferences(current)
  listeners.forEach((l) => l())
}

export const resetPreferences = () => setPreferences({ ...DEFAULT_PREFS })
export const getPreferences = () => current

const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l) }
window.addEventListener('storage', (e) => { if (e.key === KEY) { current = read(); applyPreferences(current); listeners.forEach((l) => l()) } })
applyPreferences(current)

export function usePreferences() {
  return useSyncExternalStore(subscribe, getPreferences, getPreferences)
}
