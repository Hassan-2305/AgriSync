import { useId, useMemo, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight, Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react'
import { Button, Field, Input } from '../components/ui'
import { Logo } from '../components/Logo'
import { useAuth } from '../services/auth'
import { errorMessage } from '../utils/errors'

const DEMO = { username: 'manager', password: 'Krishi@123' }
const DEMO_OPERATOR = { username: 'operator1', password: 'Krishi@123' }

/** A rolling hill: wavy top edge + furrow lines that fan out below it (lines get denser toward the horizon). */
function hill({ base, amp, freq, phase, depth, lines, x0 = -120, x1 = 920, step = 16 }) {
  const wave = (x, k = 1) => base + amp * k * (Math.sin(x * freq + phase) + 0.45 * Math.sin(x * freq * 2.3 + phase * 1.7))
  const xs = []
  for (let x = x0; x <= x1; x += step) xs.push(x)
  const line = (fn) => xs.map((x, i) => `${i ? 'L' : 'M'}${x} ${fn(x).toFixed(1)}`).join(' ')
  const top = line((x) => wave(x))
  const area = `${top} L${x1} 1000 L${x0} 1000 Z`
  const furrows = Array.from({ length: lines }, (_, i) => {
    const t = (i + 1) / (lines + 1)
    const off = depth * Math.pow(t, 1.55)
    return line((x) => wave(x, 1 + t * 0.35) + off)
  })
  return { top, area, furrows }
}

/** Layered field landscape: amber sun, soft sky glow and three rolling furrowed hills with slow CSS drift. */
function Landscape({ className, compact = false }) {
  const id = useId()
  const layers = useMemo(() => [
    { ...hill({ base: 560, amp: 16, freq: 0.0085, phase: 0.6, depth: 130, lines: 5 }), grad: 'L1', stroke: '#9FBF7F', so: 0.28, anim: 'animate-drift-slow' },
    { ...hill({ base: 640, amp: 26, freq: 0.0062, phase: 2.1, depth: 190, lines: 8 }), grad: 'L2', stroke: '#86AB91', so: 0.3, anim: 'animate-drift' },
    { ...hill({ base: 760, amp: 34, freq: 0.0048, phase: 4.2, depth: 260, lines: 11 }), grad: 'L3', stroke: '#B3CBB9', so: 0.22, anim: 'animate-drift-slow' },
  ], [])
  return (
    <svg className={className} viewBox="0 0 800 1000" preserveAspectRatio={compact ? 'xMidYMid slice' : 'xMidYMax slice'} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0D2219" />
          <stop offset="0.5" stopColor="#173D2D" />
          <stop offset="0.78" stopColor="#3B6B4A" />
          <stop offset="1" stopColor="#8A9A5A" />
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#F3C77E" stopOpacity="0.55" />
          <stop offset="0.45" stopColor="#D6A354" stopOpacity="0.18" />
          <stop offset="1" stopColor="#D6A354" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-sun`} cx="0.4" cy="0.35" r="0.8">
          <stop offset="0" stopColor="#F6D79B" />
          <stop offset="1" stopColor="#D6A354" />
        </radialGradient>
        <linearGradient id={`${id}-L1`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5C813F" /><stop offset="1" stopColor="#2F5E45" /></linearGradient>
        <linearGradient id={`${id}-L2`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2F5E45" /><stop offset="1" stopColor="#173D2D" /></linearGradient>
        <linearGradient id={`${id}-L3`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#173D2D" /><stop offset="1" stopColor="#0D2219" /></linearGradient>
      </defs>
      <rect width="800" height="1000" fill={`url(#${id}-sky)`} />
      {/* faint sky contour lines */}
      <g fill="none" stroke="#fff" strokeOpacity="0.05" strokeWidth="1">
        {Array.from({ length: 7 }, (_, i) => <path key={i} d={`M-20 ${90 + i * 46} C 200 ${40 + i * 46}, 420 ${150 + i * 46}, 820 ${70 + i * 46}`} />)}
      </g>
      <g className="origin-center animate-sun-pulse" style={{ transformBox: 'fill-box', transformOrigin: 'center' }}>
        <circle cx="620" cy="470" r="230" fill={`url(#${id}-glow)`} />
        <circle cx="620" cy="470" r="64" fill={`url(#${id}-sun)`} />
        <circle cx="620" cy="470" r="64" fill="none" stroke="#F6D79B" strokeOpacity="0.5" strokeWidth="1" />
        <circle cx="620" cy="470" r="92" fill="none" stroke="#F6D79B" strokeOpacity="0.18" strokeWidth="1" />
      </g>
      {layers.map((l, i) => (
        <g key={i} className={l.anim}>
          <path d={l.area} fill={`url(#${id}-${l.grad})`} />
          <g fill="none" stroke={l.stroke} strokeOpacity={l.so} strokeWidth="1">
            {l.furrows.map((d, j) => <path key={j} d={d} />)}
          </g>
          <path d={l.top} fill="none" stroke="#F6D79B" strokeOpacity={i === 0 ? 0.35 : 0.12} strokeWidth="1" />
        </g>
      ))}
    </svg>
  )
}

function BrandPanel() {
  return (
    <aside className="relative hidden flex-col justify-between overflow-hidden bg-forest-900 p-10 text-white lg:flex xl:p-14">
      <Landscape className="absolute inset-0 h-full w-full" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-forest-900/70 via-transparent to-forest-900/55" aria-hidden />
      <Logo tagline="Rental operations" className="relative animate-rise" />
      <div className="relative max-w-lg animate-rise [animation-delay:120ms]">
        <p className="micro-label flex items-center gap-3 !text-harvest-200"><span className="h-px w-8 bg-harvest" aria-hidden />Agricultural rental operations</p>
        <h1 className="mt-5 font-display text-display-lg font-extrabold !text-white xl:text-[4.25rem] xl:leading-[0.98]">
          Every field.<br />Every machine.<br /><span className="text-harvest">One flow.</span>
        </h1>
        <p className="mt-6 max-w-md text-[0.9375rem] leading-relaxed text-white/80">
          Bookings, machines, operators and dues for 1,200 farmers across the villages around Indore - in one place, with every tractor and harvester allocated fairly.
        </p>
      </div>
      <div className="relative flex items-center gap-3 text-sm text-white/75 animate-rise [animation-delay:240ms]">
        <span className="h-px w-8 bg-white/35" aria-hidden />Dharti Agri Rentals - Indore, Madhya Pradesh
      </div>
    </aside>
  )
}

/** Compact landscape banner for < lg screens. */
function MobileBanner() {
  return (
    <div className="relative h-44 overflow-hidden bg-forest-900 lg:hidden sm:h-52">
      <Landscape className="absolute inset-0 h-full w-full" compact />
      <div className="absolute inset-0 bg-gradient-to-b from-forest-900/60 to-transparent" aria-hidden />
      <Logo tagline="Rental operations" className="absolute left-5 top-5 sm:left-8 sm:top-7" />
    </div>
  )
}

/** Password input with a show/hide toggle; receives id/aria props from <Field>. */
function PasswordInput(props) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative">
      <Input {...props} type={show ? 'text' : 'password'} className="h-11 pr-11" />
      <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}
        className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-r-md text-ink-muted transition-colors hover:text-ink">
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  )
}

export default function LoginPage() {
  const { login, isAuthenticated } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [form, setForm] = useState({ username: '', password: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const from = location.state?.from || '/'

  if (isAuthenticated) return <Navigate to={from} replace />

  const submit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      await login(form.username.trim(), form.password)
      navigate(from, { replace: true })
    } catch (err) {
      setError(errorMessage(err, 'Could not sign in.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.12fr_1fr]">
      <BrandPanel />
      <div className="flex min-w-0 flex-col bg-canvas">
        <MobileBanner />
        <main className="relative flex flex-1 items-center justify-center px-5 py-10 sm:px-10">
          <div className="pointer-events-none absolute inset-0 hidden bg-[radial-gradient(600px_380px_at_80%_0%,rgba(214,163,84,0.14),transparent_70%)] lg:block" aria-hidden />
          <div className="relative w-full max-w-[24rem] animate-rise">
            <p className="micro-label flex items-center gap-2"><span className="h-px w-5 bg-harvest" aria-hidden />Welcome back</p>
            <h2 className="mt-3 font-display text-display-md font-extrabold">Sign in</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">Pick up where the field left off. Sign in to manage today's work.</p>

            <form onSubmit={submit} className="mt-8 space-y-5" noValidate>
              {error && <div role="alert" className="rounded-md border border-danger-border bg-danger-soft px-3 py-2.5 text-sm font-medium text-danger">{error}</div>}
              <Field label="Username" required>
                <Input className="h-11" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} autoComplete="username" autoFocus required />
              </Field>
              <Field label="Password" required>
                <PasswordInput value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="current-password" required />
              </Field>
              <Button type="submit" size="lg" className="h-12 w-full text-[0.9375rem]" loading={loading} disabled={!form.username || !form.password}>
                Sign in {!loading && <ArrowRight className="h-4 w-4" aria-hidden />}
              </Button>
            </form>

            <div className="mt-8 rounded-lg border border-dashed border-stone-300 bg-white/70 p-4 shadow-sm">
              <p className="micro-label flex items-center gap-1.5"><KeyRound className="h-3 w-3" aria-hidden />Development demo credentials</p>
              <p className="mt-2.5 text-sm text-ink-soft">Manager: <code className="rounded bg-stone-100 px-1.5 py-0.5 text-xs">{DEMO.username}</code> / <code className="rounded bg-stone-100 px-1.5 py-0.5 text-xs">{DEMO.password}</code></p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => setForm(DEMO)}>Fill manager login</Button>
                <Button variant="ghost" size="sm" onClick={() => setForm(DEMO_OPERATOR)}>Fill operator login</Button>
              </div>
            </div>
            <p className="mt-6 flex items-center gap-2 text-xs text-ink-muted"><ShieldCheck className="h-3.5 w-3.5 text-leaf-500" aria-hidden />Secured session. Operators get a read-only view.</p>
          </div>
        </main>
      </div>
    </div>
  )
}
