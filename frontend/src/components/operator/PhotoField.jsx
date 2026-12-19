import { useRef, useState } from 'react'
import { Camera, CheckCircle2, Loader2 } from 'lucide-react'
import { cn } from '../../utils/cn'
import { compressImage } from '../../offline/image'

/** Camera / gallery picker that shrinks the photo to a data URL (stored offline as text). value = data URL | null */
export function PhotoField({ label, hint, value, onChange, required }) {
  const input = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const pick = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true); setError('')
    try { onChange(await compressImage(file)) } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <div>
      <span className="mb-1.5 block text-base font-bold text-ink">{label}{required && <span className="text-danger"> *</span>}</span>
      <input ref={input} type="file" accept="image/*" capture="environment" onChange={pick} className="sr-only" aria-label={label} />
      <button
        type="button" onClick={() => input.current?.click()}
        className={cn('relative flex h-40 w-full items-center justify-center overflow-hidden rounded-xl border-2 border-dashed bg-white text-ink-soft',
          value ? 'border-success' : 'border-stone-400 active:bg-stone-100')}
      >
        {value ? (
          <>
            <img src={value} alt="" className="absolute inset-0 h-full w-full object-cover" />
            <span className="absolute bottom-2 right-2 flex items-center gap-1.5 rounded-full bg-forest/90 px-3 py-1.5 text-sm font-bold text-white"><CheckCircle2 className="h-4 w-4" /> Retake</span>
          </>
        ) : busy ? <Loader2 className="h-8 w-8 animate-spin" /> : (
          <span className="flex flex-col items-center gap-1.5 text-base font-bold"><Camera className="h-9 w-9" aria-hidden />Take photo / फोटो लें</span>
        )}
      </button>
      {error ? <p role="alert" className="mt-1 text-sm font-semibold text-danger">{error}</p> : hint ? <p className="mt-1 text-sm text-ink-muted">{hint}</p> : null}
    </div>
  )
}
