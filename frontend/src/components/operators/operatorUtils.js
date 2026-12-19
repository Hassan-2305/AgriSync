import { todayISO } from '../../utils/format'

export const DAY_START = 6
export const DAY_END = 18
export const pct = (hour) => ((Math.min(DAY_END, Math.max(DAY_START, hour)) - DAY_START) / (DAY_END - DAY_START)) * 100
export const clockToHour = (clock) => { const [h, m] = String(clock).split(':'); return Number(h) + Number(m || 0) / 60 }

/** Today's reservations (IST) with from/to as hours since midnight, clipped to the 06-18 window. */
export const todayJobs = (operator) => {
  const midnight = new Date(`${todayISO()}T00:00:00+05:30`).getTime()
  const hourOf = (iso) => (new Date(iso).getTime() - midnight) / 3_600_000
  return (operator.upcoming_reservations ?? [])
    .map((r) => ({ ...r, from: hourOf(r.start), to: hourOf(r.end) }))
    .filter((r) => r.to > DAY_START && r.from < DAY_END && r.to > 0 && r.from < 24)
}

/** Booked hours today and share of the shift they fill (0..1+). */
export const workload = (operator) => {
  const jobs = todayJobs(operator)
  const booked = jobs.reduce((t, r) => t + (Math.min(DAY_END, r.to) - Math.max(DAY_START, r.from)), 0)
  const shift = Math.max(0.5, clockToHour(operator.shift_end) - clockToHour(operator.shift_start))
  return { jobs, booked, shift, ratio: booked / shift }
}

export const workloadLabel = (ratio) => (ratio === 0 ? 'Free today' : ratio < 0.5 ? 'Light' : ratio < 0.85 ? 'Busy' : 'Fully booked')
