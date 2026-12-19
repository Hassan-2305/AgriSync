import { formatNumber } from '../../utils/format'

// "hour" -> "hours", used in labels and quantity text.
export const UNIT_PLURAL = { hour: 'hours', acre: 'acres', day: 'days' }
export const UNIT_SHORT = { hour: 'h', acre: 'ac', day: 'd' }
export const unitLabel = (unit) => UNIT_PLURAL[unit] ?? unit
export const formatQuantity = (qty, unit) => `${formatNumber(qty)} ${unitLabel(unit)}`

// Backend dates are IST wall-clock. <input type="datetime-local"> has no timezone, so we convert by hand.
const IST_OFFSET = '+05:30'

/** ISO string -> "YYYY-MM-DDTHH:mm" in Asia/Kolkata (value for datetime-local). */
export function toIstInput(iso) {
  if (!iso) return ''
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(iso))
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
}

/** "YYYY-MM-DDTHH:mm" (IST) -> ISO string the API accepts. */
export const fromIstInput = (value) => (value ? `${value}:00${IST_OFFSET}` : null)

/**
 * Which actions a booking offers right now. Operators can only start/complete (the API also enforces this).
 * Returns keys: schedule, edit, cancel, start, complete, invoice
 */
export function availableActions(booking, isManager) {
  const out = []
  if (booking.status === 'pending' && isManager) out.push('schedule', 'edit', 'cancel')
  if (booking.status === 'scheduled') { out.push('start'); if (isManager) out.push('cancel') }
  if (booking.status === 'in_progress') out.push('complete')
  if (booking.status === 'completed' && booking.invoice && isManager) out.push('invoice')
  return out
}
