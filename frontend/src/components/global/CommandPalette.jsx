import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import * as RadixDialog from '@radix-ui/react-dialog'
import { ArrowRight, CornerDownLeft, History, Search, X } from 'lucide-react'
import { useAuth } from '../../services/auth'
import { globalSearch } from '../../services/search'
import { useDebounce } from '../../hooks/useDebounce'
import { useLocalStorage } from '../../hooks/useLocalStorage'
import { errorMessage } from '../../utils/errors'
import { cn } from '../../utils/cn'
import { Spinner } from '../ui'
import { buildCommands, matchCommands } from './commands'

const GROUP_ICON_TONE = 'bg-stone-100 text-ink-soft'
const kbd = 'rounded border border-stone-300 bg-white px-1.5 py-0.5 font-sans text-[11px] font-semibold text-ink-muted'

function Row({ id, active, onSelect, onHover, icon: Icon, title, subtitle, trailing }) {
  return (
    <div
      id={id} role="option" aria-selected={active} tabIndex={-1} onClick={onSelect} onMouseMove={onHover}
      className={cn('flex min-h-[44px] cursor-pointer items-center gap-3 rounded-md px-3 py-2 transition-colors duration-100', active ? 'bg-forest text-white' : 'text-ink hover:bg-stone-50')}
    >
      {Icon && <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded', active ? 'bg-white/15 text-white' : GROUP_ICON_TONE)} aria-hidden><Icon className="h-4 w-4" /></span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{title}</span>
        {subtitle && <span className={cn('block truncate text-xs', active ? 'text-white/75' : 'text-ink-muted')}>{subtitle}</span>}
      </span>
      {trailing ?? (active && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-white/70" aria-hidden />)}
    </div>
  )
}

/**
 * Global search + command palette (Ctrl/Cmd+K). ARIA combobox/listbox pattern: focus stays in the input, arrow keys move
 * aria-activedescendant. Data comes from GET /search/ (role-filtered on the server); commands are client-side.
 */
export function CommandPalette({ open, onOpenChange }) {
  const navigate = useNavigate()
  const { isManager } = useAuth()
  const [query, setQuery] = useState('')
  const [recent, setRecent] = useLocalStorage('kf_recent_searches', [])
  const [state, setState] = useState({ loading: false, error: null, data: null })
  const [active, setActive] = useState(0)
  const listRef = useRef(null)
  const reqId = useRef(0)
  const q = query.trim()
  const debounced = useDebounce(q, 250)
  const { actions, pages } = useMemo(() => buildCommands(isManager), [isManager])

  useEffect(() => { if (!open) { setQuery(''); setState({ loading: false, error: null, data: null }); setActive(0) } }, [open])

  // Server search (only for >= 2 chars). Stale/aborted responses are ignored.
  useEffect(() => {
    if (!open) return undefined
    if (debounced.length < 2) { setState({ loading: false, error: null, data: null }); return undefined }
    const id = ++reqId.current
    const ctrl = new AbortController()
    setState((s) => ({ ...s, loading: true, error: null }))
    globalSearch(debounced, { limit: 5, signal: ctrl.signal })
      .then((data) => { if (id === reqId.current) setState({ loading: false, error: null, data }) })
      .catch((err) => { if (id === reqId.current && err?.code !== 'ERR_CANCELED') setState({ loading: false, error: errorMessage(err), data: null }) })
    return () => ctrl.abort()
  }, [debounced, open])

  const remember = useCallback((text) => {
    const t = text.trim()
    if (t.length < 2) return
    setRecent((r) => [t, ...r.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 6))
  }, [setRecent])

  const go = useCallback((to, { save = false } = {}) => {
    if (save) remember(q)
    onOpenChange(false)
    // transition: keep the current page on screen while a lazy page chunk loads instead of flashing the fallback
    startTransition(() => navigate(to))
  }, [navigate, onOpenChange, q, remember])

  // Build sections -> flat row list (keyboard order == visual order).
  const sections = useMemo(() => {
    const out = []
    if (!q) {
      if (recent.length) out.push({ key: 'recent', label: 'Recent searches', rows: recent.map((r) => ({ id: `recent:${r}`, title: r, icon: History, onSelect: () => setQuery(r) })) })
      out.push({ key: 'actions', label: 'Quick actions', rows: actions.map((a) => ({ id: a.id, title: a.label, icon: a.icon, subtitle: a.detail, onSelect: () => go(a.to) })) })
      out.push({ key: 'pages', label: 'Go to', rows: pages.map((p) => ({ id: p.id, title: p.label, icon: p.icon, subtitle: p.hint, onSelect: () => go(p.to) })) })
      return out
    }
    const a = matchCommands(actions, q), p = matchCommands(pages, q).slice(0, 6)
    if (a.length) out.push({ key: 'actions', label: 'Actions', rows: a.map((x) => ({ id: x.id, title: x.label, icon: x.icon, subtitle: x.detail, onSelect: () => go(x.to) })) })
    if (p.length) out.push({ key: 'pages', label: 'Pages', rows: p.map((x) => ({ id: x.id, title: x.label, icon: x.icon, subtitle: x.hint, onSelect: () => go(x.to) })) })
    if (state.data && debounced === q) {
      state.data.groups.forEach((g) => out.push({
        key: g.key, label: g.label,
        rows: g.items.map((i) => ({ id: `${g.key}:${i.id}`, title: i.title, subtitle: i.subtitle, icon: ArrowRight, onSelect: () => go(i.link, { save: true }) })),
      }))
    }
    return out
  }, [q, recent, actions, pages, state.data, debounced, go])

  const rows = useMemo(() => sections.flatMap((s) => s.rows), [sections])
  const signature = rows.map((r) => r.id).join('|')
  useEffect(() => { setActive(0) }, [signature])
  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [active, signature])

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (rows.length ? (i + 1) % rows.length : 0)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (rows.length ? (i - 1 + rows.length) % rows.length : 0)) }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0) }
    else if (e.key === 'End') { e.preventDefault(); setActive(Math.max(0, rows.length - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); rows[active]?.onSelect() }
  }

  const searching = q.length >= 2 && (state.loading || debounced !== q)
  const noData = q.length >= 2 && !searching && !state.error && state.data && state.data.total === 0
  const nothing = q && rows.length === 0 && !searching
  let flat = -1

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-[60] bg-forest-900/55 backdrop-blur-[2px] animate-overlay-in" />
        <RadixDialog.Content
          aria-describedby="cp-desc"
          onOpenAutoFocus={(e) => { e.preventDefault(); document.getElementById('cp-input')?.focus() }}
          className="fixed inset-x-3 top-[max(0.75rem,9vh)] z-[60] mx-auto flex max-h-[min(34rem,calc(100dvh-1.5rem))] max-w-[40rem] flex-col overflow-hidden rounded-xl border border-stone-200 bg-white shadow-xl animate-fade-in"
        >
          <RadixDialog.Title className="sr-only">Search and commands</RadixDialog.Title>
          <RadixDialog.Description id="cp-desc" className="sr-only">Search farmers, bookings, equipment, invoices and more, or run a command. Use the arrow keys to move and Enter to open.</RadixDialog.Description>
          <div className="flex items-center gap-3 border-b border-stone-200 px-4">
            <Search className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden />
            <input
              id="cp-input" type="text" role="combobox" aria-expanded="true" aria-controls="cp-list" aria-autocomplete="list"
              aria-activedescendant={rows[active] ? `cp-opt-${rows[active].id}` : undefined} aria-label="Search or type a command"
              autoComplete="off" autoCorrect="off" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKeyDown}
              placeholder={isManager ? 'Search farmers, bookings, machines, invoices... or type a command' : 'Search jobs, machines, tools... or type a command'}
              className="h-14 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-faint focus-visible:ring-0 focus-visible:ring-offset-0"
            />
            {searching && <Spinner className="h-4 w-4" />}
            {query && <button type="button" onClick={() => { setQuery(''); document.getElementById('cp-input')?.focus() }} aria-label="Clear search" className="flex h-9 w-9 items-center justify-center rounded text-ink-muted hover:bg-stone-100"><X className="h-4 w-4" /></button>}
            <RadixDialog.Close aria-label="Close search" className="hidden h-8 items-center rounded border border-stone-300 px-2 text-[11px] font-semibold text-ink-muted hover:bg-stone-100 sm:flex">Esc</RadixDialog.Close>
          </div>

          <div id="cp-list" role="listbox" aria-label="Results" ref={listRef} className="thin-scroll min-h-[8rem] flex-1 overflow-y-auto p-2">
            {state.error && <p role="alert" className="mx-2 my-2 rounded-md border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger">Search is unavailable: {state.error}. Commands still work.</p>}
            {sections.map((s) => (
              <div key={s.key} role="group" aria-label={s.label} className="mb-1">
                <p className="micro-label flex items-center justify-between px-3 pb-1 pt-2" aria-hidden>
                  {s.label}
                  {s.key === 'recent' && <button type="button" onClick={() => setRecent([])} className="text-[11px] font-semibold normal-case tracking-normal text-ink-muted hover:text-ink">Clear</button>}
                </p>
                {s.rows.map((r) => {
                  flat += 1
                  const i = flat
                  return <Row key={r.id} id={`cp-opt-${r.id}`} active={i === active} onSelect={r.onSelect} onHover={() => setActive(i)} icon={r.icon} title={r.title} subtitle={r.subtitle} />
                })}
              </div>
            ))}
            {searching && !state.data && <p className="px-4 py-3 text-sm text-ink-muted">Searching...</p>}
            {noData && !rows.length && <p className="px-4 py-6 text-center text-sm text-ink-muted">Nothing found for &ldquo;{q}&rdquo;. Try a name, phone number, booking or invoice reference, or a machine code.</p>}
            {nothing && !noData && !state.error && q.length < 2 && <p className="px-4 py-6 text-center text-sm text-ink-muted">Type at least 2 characters to search records.</p>}
            {noData && rows.length > 0 && <p className="px-4 py-2 text-xs text-ink-muted">No records matched &ldquo;{q}&rdquo;.</p>}
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-stone-200 bg-stone-50/80 px-4 py-2 text-[11px] text-ink-muted">
            <span className="hidden items-center gap-3 sm:flex"><span><kbd className={kbd}>&uarr;</kbd> <kbd className={kbd}>&darr;</kbd> move</span><span><kbd className={kbd}>Enter</kbd> open</span><span><kbd className={kbd}>Esc</kbd> close</span></span>
            <span className="sm:hidden">Tap a result to open it</span>
            <span aria-live="polite" role="status">{q.length >= 2 && !searching ? `${rows.length} result${rows.length === 1 ? '' : 's'}` : ''}</span>
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  )
}
