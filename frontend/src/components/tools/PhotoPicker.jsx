import { useEffect, useMemo, useRef } from 'react'
import { Camera, X } from 'lucide-react'

const MAX = 4

/** Phone-camera friendly photo input with thumbnails. `files` is a File[] owned by the parent. */
export function PhotoPicker({ label = 'Photos', files, onChange, hint }) {
  const input = useRef(null)
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files])
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls])

  const add = (e) => {
    const picked = Array.from(e.target.files || [])
    onChange([...files, ...picked].slice(0, MAX))
    e.target.value = ''
  }

  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold text-ink">{label}</p>
      <div className="flex flex-wrap items-center gap-2">
        {urls.map((u, i) => (
          <div key={u} className="relative h-16 w-16 overflow-hidden rounded-md border border-stone-200">
            <img src={u} alt={`${label} ${i + 1}`} className="h-full w-full object-cover" />
            <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => onChange(files.filter((_, j) => j !== i))}
              className="absolute right-0.5 top-0.5 grid h-5 w-5 place-items-center rounded-full bg-ink/70 text-white focus-visible:ring-2 focus-visible:ring-harvest">
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}
        {files.length < MAX && (
          <button type="button" onClick={() => input.current?.click()}
            className="flex h-16 min-w-16 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-stone-400 px-3 text-xs font-semibold text-ink-muted transition-colors duration-150 hover:border-forest-400 hover:text-forest-700 focus-visible:ring-2 focus-visible:ring-harvest">
            <Camera className="h-4 w-4" aria-hidden />Add photo
          </button>
        )}
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" multiple className="sr-only" onChange={add} aria-label={`${label}: choose photo`} />
      </div>
      <p className="mt-1.5 text-xs text-ink-muted">{hint || 'JPEG, PNG or WebP, up to 5 MB each.'}</p>
    </div>
  )
}
