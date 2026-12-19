import { useState } from 'react'
import { Search, X } from 'lucide-react'
import { listFarmers } from '../../services/farmers'
import { useAsync } from '../../hooks/useAsync'
import { useDebounce } from '../../hooks/useDebounce'
import { Input, Spinner } from '../ui'

/** Find a farmer by phone or name; shows the first matches as tappable rows. value = farmer object | null */
export function FarmerPicker({ value, onChange, error }) {
  const [q, setQ] = useState('')
  const dq = useDebounce(q.trim(), 250)
  const { data, loading } = useAsync(() => listFarmers({ search: dq, page_size: 6, is_active: true }), [dq], { enabled: !value && dq.length >= 2 })

  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-md border border-forest-200 bg-forest-50 px-3 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-forest-800">{value.name}</p>
          <p className="truncate text-xs text-ink-muted">{value.phone} - {value.village_name}</p>
        </div>
        <button type="button" onClick={() => onChange(null)} aria-label="Change farmer"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-ink-muted hover:bg-white focus-visible:ring-2 focus-visible:ring-harvest"><X className="h-4 w-4" /></button>
      </div>
    )
  }
  const rows = data?.results || []
  return (
    <div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Phone number or name" className="pl-9" error={!!error} aria-label="Search farmer" autoComplete="off" />
        {loading && <Spinner className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2" />}
      </div>
      {dq.length >= 2 && !loading && (
        <ul className="mt-1.5 max-h-48 overflow-auto rounded-md border border-stone-200 bg-white shadow-sm">
          {rows.length === 0 && <li className="px-3 py-3 text-sm text-ink-muted">No farmer found for "{dq}".</li>}
          {rows.map((f) => (
            <li key={f.id}>
              <button type="button" onClick={() => onChange(f)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-stone-50 focus-visible:bg-stone-50 focus-visible:outline-none">
                <span className="min-w-0 truncate text-sm font-semibold text-ink">{f.name}</span>
                <span className="shrink-0 text-xs text-ink-muted">{f.phone} - {f.village_name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-1 text-xs font-medium text-danger">{error}</p>}
    </div>
  )
}
