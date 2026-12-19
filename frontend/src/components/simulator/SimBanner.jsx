import { FlaskConical } from 'lucide-react'

/** Persistent label required on every simulator screen. */
export default function SimBanner() {
  return (
    <div role="status" className="sticky top-0 z-20 flex items-center gap-2 rounded-md border border-harvest/60 bg-[#FBF1DC] px-3 py-2.5 text-sm text-ink">
      <FlaskConical className="h-4 w-4 shrink-0 text-warning" aria-hidden />
      <p className="min-w-0"><span className="font-bold tracking-wide">SIMULATED DATA</span> - your live records are untouched. Every run happens inside a transaction that is rolled back.</p>
    </div>
  )
}
