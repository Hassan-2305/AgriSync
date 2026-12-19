import { formatNumber } from '../../utils/format'

export const UNIT_WORD = { hour: 'hours', acre: 'acres', day: 'days' }

export const fmtQty = (value, unit) => `${formatNumber(value)} ${UNIT_WORD[unit] ?? unit}`

/** Offline operation types -> plain words (fieldwork.operations.OPERATIONS). */
export const OP_LABEL = {
  start: 'Start job', pause: 'Pause', resume: 'Resume', downtime: 'Log downtime', fuel: 'Fuel fill',
  breakdown: 'Breakdown report', complete: 'Complete job', confirm: 'Farmer confirmation', photo: 'Photo',
}

export const CONFLICT_TONE = { conflict: 'warning', rejected: 'danger' }
export const CONFLICT_LABEL = { conflict: 'Conflict', rejected: 'Rejected' }

/** A short, human line for each key of an offline entry's payload (images are already stripped by the API). */
export function payloadLines(payload) {
  return Object.entries(payload ?? {})
    .filter(([, v]) => v !== null && v !== '' && v !== undefined)
    .map(([k, v]) => [k.replace(/_/g, ' '), typeof v === 'object' ? JSON.stringify(v) : String(v)])
}
