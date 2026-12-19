import { useEffect, useState } from 'react'
import { MapPin, Search, X } from 'lucide-react'
import { Input, Spinner } from '../ui'
import { listFarmers } from '../../services/farmers'
import { useDebounce } from '../../hooks/useDebounce'
import { formatNumber } from '../../utils/format'

/** Selected farmer summary line. */
const FarmerLine = ({ farmer }) => (
  <span className="flex min-w-0 flex-col text-left">
    <span className="truncate text-sm font-semibold text-ink">{farmer.name}</span>
    <span className="flex items-center gap-1 truncate text-xs text-ink-muted">
      <MapPin className="h-3 w-3 shrink-0" aria-hidden />{farmer.village_name}
      <span aria-hidden>-</span><span className="num">{formatNumber(farmer.area_acres)} acres</span>
    </span>
  </span>
)

/**
 * Searchable farmer select. `value` is the chosen farmer object (or null).
 * Types in the box -> debounced GET farmers/?search= -> pick one from the list.
 */
export function FarmerPicker({ value, onChange, error, id, disabled }) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [results, setResults] = useState([])
  const [loading, setLoading] = useState(false)
  const query = useDebounce(text, 250)

  useEffect(() => {
    if (!open) return undefined
    let cancelled = false
    setLoading(true)
    listFarmers({ search: query || undefined, is_active: true, page_size: 8, ordering: 'name' })
      .then((d) => { if (!cancelled) setResults(d.results) })
      .catch(() => { if (!cancelled) setResults([]) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [query, open])

  if (value && !open) {
    return (
      <div className="flex h-12 items-center justify-between gap-2 rounded-md border border-stone-300 bg-white px-3">
        <FarmerLine farmer={value} />
        {!disabled && (
          <button type="button" aria-label="Change farmer" onClick={() => { setText(''); setOpen(true) }}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded text-ink-muted hover:bg-stone-100"><X className="h-4 w-4" /></button>
        )}
      </div>
    )
  }

  const pick = (farmer) => { onChange(farmer); setOpen(false) }
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
      <Input id={id} error={error} className="pl-9" placeholder="Search farmer by name, phone or village" role="combobox" aria-expanded={open} aria-controls="farmer-options"
        autoComplete="off" autoFocus={!!value} onBlur={() => value && setOpen(false)} value={text} onFocus={() => setOpen(true)} onChange={(e) => { setText(e.target.value); setOpen(true) }}
        onKeyDown={(e) => { if (e.key === 'Escape' && open && value) { e.stopPropagation(); setOpen(false) } }} />
      {open && (
        <ul id="farmer-options" role="listbox" onMouseDown={(e) => e.preventDefault()} className="thin-scroll absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-md border border-stone-200 bg-white p-1 shadow-lg">
          {loading && <li className="flex items-center gap-2 px-3 py-2 text-sm text-ink-muted"><Spinner /> Searching...</li>}
          {!loading && results.length === 0 && <li className="px-3 py-2 text-sm text-ink-muted">No active farmer found.</li>}
          {results.map((f) => (
            <li key={f.id} role="option" aria-selected={value?.id === f.id}>
              <button type="button" onClick={() => pick(f)} className="flex min-h-11 w-full items-center rounded px-3 py-1.5 hover:bg-stone-100"><FarmerLine farmer={f} /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
