import { format, formatDistanceToNowStrict, isValid, parseISO } from 'date-fns'

const TZ = 'Asia/Kolkata'
const inrFormatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
const numberFormatter = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 })

const toDate = (value) => {
  if (!value) return null
  const d = value instanceof Date ? value : parseISO(value)
  return isValid(d) ? d : null
}

// Wall-clock parts in Asia/Kolkata regardless of the browser's own timezone.
const istParts = (date) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(date)
  return Object.fromEntries(parts.map((p) => [p.type, p.value]))
}

export const formatINR = (value) => inrFormatter.format(Number(value) || 0)
export const formatNumber = (value) => numberFormatter.format(Number(value) || 0)

/** "19 Dec 2026" - accepts ISO date, ISO datetime or Date. */
export const formatDate = (value) => {
  const d = toDate(value)
  if (!d) return '-'
  if (typeof value === 'string' && value.length === 10) return format(d, 'd MMM yyyy') // plain date, no tz shift
  const p = istParts(d)
  return `${Number(p.day)} ${p.month} ${p.year}`
}

/** "14:30" in Asia/Kolkata. */
export const formatTime = (value) => {
  const d = toDate(value)
  if (!d) return '-'
  const p = istParts(d)
  return `${p.hour}:${p.minute}`
}

/** "HH:MM:SS" (backend TimeField) -> "06:00" */
export const formatClock = (value) => (value ? String(value).slice(0, 5) : '-')

export const formatDateTime = (value) => {
  const d = toDate(value)
  return d ? `${formatDate(value)}, ${formatTime(value)}` : '-'
}

/** "3 days ago" / "in 2 hours" */
export const formatRelative = (value) => {
  const d = toDate(value)
  return d ? formatDistanceToNowStrict(d, { addSuffix: true }) : '-'
}

/** Today as YYYY-MM-DD in Asia/Kolkata (for date inputs and ?scheduled_on=). */
export const todayISO = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ })

/** Fractional hour of day (14:30 -> 14.5) in Asia/Kolkata; used by timelines. */
export const hourOfDay = (value) => {
  const d = toDate(value)
  if (!d) return 0
  const p = istParts(d)
  return Number(p.hour) + Number(p.minute) / 60
}

export const initials = (name = '') =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?'

export const greeting = () => {
  const h = hourOfDay(new Date())
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

export const pluralize = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
