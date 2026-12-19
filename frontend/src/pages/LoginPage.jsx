import { useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Eye, EyeOff, KeyRound } from 'lucide-react'
import { Button, Field, Furrow, Input } from '../components/ui'
import { Logo, LogoMark } from '../components/Logo'
import { useAuth } from '../services/auth'
import { errorMessage } from '../utils/errors'

const DEMO = { username: 'manager', password: 'Krishi@123' }

function BrandPanel() {
  return (
    <aside className="relative hidden flex-col justify-between overflow-hidden bg-forest p-10 text-white lg:flex xl:p-14">
      <Furrow className="text-white/[0.09]" lines={18} amplitude={16} />
      <Logo />
      <div className="relative max-w-lg">
        <p className="micro-label !text-harvest-300">Agricultural rental operations</p>
        <h1 className="mt-4 font-display text-5xl font-extrabold leading-[1.05] !text-white xl:text-6xl">
          Every field.<br />Every machine.<br /><span className="text-harvest">One flow.</span>
        </h1>
        <p className="mt-6 max-w-md text-base leading-relaxed text-white/75">
          Bookings, machines, operators and dues for 1,200 farmers across the villages around Indore - in one place, with every tractor and harvester allocated fairly.
        </p>
      </div>
      <p className="relative text-sm text-white/60">Dharti Agri Rentals - Indore, Madhya Pradesh</p>
    </aside>
  )
}

/** Password input with a show/hide toggle; receives id/aria props from <Field>. */
function PasswordInput(props) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative">
      <Input {...props} type={show ? 'text' : 'password'} className="pr-11" />
      <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}
        className="absolute right-0 top-0 flex h-10 w-10 items-center justify-center text-ink-muted hover:text-ink">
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
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <BrandPanel />
      <main className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden"><LogoMark /><span className="font-display text-xl font-extrabold text-forest">Krishi<span className="text-harvest-500">Flow</span></span></div>
          <h2 className="font-display text-3xl font-extrabold">Sign in</h2>
          <p className="mt-1.5 text-sm text-ink-muted">Welcome back. Sign in to manage today's work.</p>

          <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
            {error && <div role="alert" className="rounded border border-danger-border bg-danger-soft px-3 py-2.5 text-sm font-medium text-danger">{error}</div>}
            <Field label="Username" required>
              <Input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} autoComplete="username" autoFocus required />
            </Field>
            <Field label="Password" required>
              <PasswordInput value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="current-password" required />
            </Field>
            <Button type="submit" size="lg" className="w-full" loading={loading} disabled={!form.username || !form.password}>Sign in</Button>
          </form>

          <div className="mt-8 rounded-md border border-dashed border-stone-300 bg-white/60 p-4">
            <p className="micro-label flex items-center gap-1.5"><KeyRound className="h-3 w-3" aria-hidden />Development demo credentials</p>
            <p className="mt-2 text-sm text-ink-soft">Manager: <code className="rounded bg-stone-100 px-1 py-0.5 text-xs">{DEMO.username}</code> / <code className="rounded bg-stone-100 px-1 py-0.5 text-xs">{DEMO.password}</code></p>
            <Button variant="secondary" size="sm" className="mt-3" onClick={() => setForm(DEMO)}>Fill manager login</Button>
          </div>
        </div>
      </main>
    </div>
  )
}
