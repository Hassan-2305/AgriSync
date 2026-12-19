import { addDays as dfAddDays, format, parseISO } from 'date-fns'
import { formatTime, hourOfDay } from '../../utils/format'

// Must match the backend's SCHEDULE_DAY_START_HOUR / SCHEDULE_DAY_END_HOUR.
export const DAY_START = 6
export const DAY_END = 18
export const DAY_HOURS = DAY_END - DAY_START

/** Machines that cannot take work. Reservations on them are flagged as conflicts. */
export const isUnavailable = (status) => status === 'maintenance' || status === 'out_of_service'

/** ISO datetime -> "YYYY-MM-DD" in Asia/Kolkata. */
export const istDateKey = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

export const addDays = (dateStr, n) => format(dfAddDays(parseISO(dateStr), n), 'yyyy-MM-dd')
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000)
export const dayLabel = (dateStr, pattern = 'EEE d MMM') => format(parseISO(dateStr), pattern)

/** Hours since 00:00 of `baseDate` (IST). 30 hours = 06:00 on the next day. */
export const absHour = (iso, baseDate) => daysBetween(baseDate, istDateKey(iso)) * 24 + hourOfDay(iso)

/**
 * Split a reservation into the visible pieces of the 06:00-18:00 window of each shown day.
 * left / width are percentages of the whole track (all days side by side).
 * cutStart / cutEnd tell the block it was clipped (overnight or multi-day tool rental).
 */
export function segmentsFor(reservation, days) {
  const s = absHour(reservation.start, days[0])
  const e = absHour(reservation.end, days[0])
  const total = DAY_HOURS * days.length
  const out = []
  days.forEach((_, i) => {
    const w0 = i * 24 + DAY_START
    const w1 = i * 24 + DAY_END
    const a = Math.max(s, w0)
    const b = Math.min(e, w1)
    if (b > a) out.push({ left: ((i * DAY_HOURS + a - w0) / total) * 100, width: ((b - a) / total) * 100, hours: b - a, cutStart: s < w0, cutEnd: e > w1 })
  })
  return out
}

/** Left offset (%) of "now" if it falls inside a visible window, else null. */
export function nowPosition(days) {
  const nowIso = new Date().toISOString()
  const h = absHour(nowIso, days[0])
  for (let i = 0; i < days.length; i += 1) {
    const w0 = i * 24 + DAY_START
    if (h >= w0 && h <= w0 + DAY_HOURS) return ((i * DAY_HOURS + h - w0) / (DAY_HOURS * days.length)) * 100
  }
  return null
}

/** "14:32" in IST for the Now marker. */
export const nowLabel = () => formatTime(new Date().toISOString())

/** Approximate pixel width of one hour on the track (matches Timeline's min track width). */
export const hourPx = (dayCount) => (dayCount === 1 ? 44 : dayCount <= 3 ? 34 : 22)

/** Booked hours of one resource inside the visible window. */
export const bookedHours = (reservations, days) => reservations.reduce((sum, r) => sum + segmentsFor(r, days).reduce((a, s) => a + s.hours, 0), 0)

// Accent stripe per service so the same job type is recognisable at a glance.
const SERVICE_COLOURS = ['#D6A354', '#2F5E45', '#1F6577', '#8F6521', '#729B50', '#7B5EA7', '#B4432F', '#6A6656']
export const serviceColour = (name = '') => {
  let hash = 0
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) % 997
  return SERVICE_COLOURS[hash % SERVICE_COLOURS.length]
}

/** The numbers shown above the timeline. */
export function summarise(reservations, days, equipment) {
  const jobs = new Set()
  let machineHours = 0
  let conflicts = 0
  reservations.forEach((r) => {
    const segs = segmentsFor(r, days)
    if (!segs.length) return
    jobs.add(r.booking)
    if (r.equipment) machineHours += segs.reduce((sum, s) => sum + s.hours, 0)
    if (r.equipment && isUnavailable(r.equipment_status)) conflicts += 1
  })
  const usable = equipment.filter((e) => !isUnavailable(e.status)).length
  const capacity = usable * DAY_HOURS * days.length
  return { jobs: jobs.size, machineHours, conflicts, utilisation: capacity ? Math.round((machineHours / capacity) * 100) : 0, usable }
}


/** Shared drag state (HTML5 dataTransfer is not readable during dragover, so the dragged block is kept here). */
export const drag = { current: null }

/** Decimal hour (6.5 = 06:30) on a YYYY-MM-DD day -> ISO string in IST. */
export function istIso(day, hour) {
  const h = Math.floor(hour)
  const m = Math.round((hour - h) * 60)
  return `${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+05:30`
}

/** A leave (start_date..end_date, inclusive) as a pseudo reservation so segmentsFor can slice it per day. */
export const leaveSpan = (lv) => ({ start: istIso(lv.start_date, DAY_START), end: istIso(lv.end_date, DAY_END) })

export const URGENCY = {
  0: { label: 'Normal', tone: 'neutral' },
  1: { label: 'High', tone: 'warning' },
  2: { label: 'Critical', tone: 'danger' },
}
