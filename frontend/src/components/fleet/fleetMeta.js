import { formatDate, formatTime } from '../../utils/format'

/** Display metadata for the computed maintenance status (see fleet.services.maintenance_status). */
export const MAINT = {
  healthy: { label: 'Healthy', tone: 'success', bar: 'bg-leaf-400', rank: 6 },
  service_approaching: { label: 'Service approaching', tone: 'info', bar: 'bg-harvest-400', rank: 4 },
  service_due: { label: 'Service due', tone: 'warning', bar: 'bg-harvest-500', rank: 3 },
  service_overdue: { label: 'Service overdue', tone: 'danger', bar: 'bg-danger', rank: 2 },
  breakdown: { label: 'Breakdown', tone: 'danger', bar: 'bg-danger', rank: 0 },
  under_repair: { label: 'Under repair', tone: 'warning', bar: 'bg-harvest-500', rank: 1 },
  out_of_service: { label: 'Out of service', tone: 'neutral', bar: 'bg-stone-400', rank: 5 },
}

export const INCIDENT_STEPS = [
  { key: 'reported', label: 'Reported' },
  { key: 'diagnosing', label: 'Diagnosing' },
  { key: 'awaiting_parts', label: 'Awaiting parts' },
  { key: 'repairing', label: 'Repairing' },
  { key: 'resolved', label: 'Resolved' },
]

export const SEVERITY = { minor: { label: 'Minor', tone: 'neutral' }, major: { label: 'Major', tone: 'warning' }, critical: { label: 'Critical', tone: 'danger' } }
export const ORDER_STATUS = {
  open: { label: 'Open', tone: 'info' }, awaiting_parts: { label: 'Awaiting parts', tone: 'warning' },
  in_repair: { label: 'In repair', tone: 'brand' }, completed: { label: 'Completed', tone: 'success' }, cancelled: { label: 'Cancelled', tone: 'neutral' },
}
export const ORDER_KIND = { preventive: 'Preventive service', breakdown: 'Breakdown repair', inspection: 'Inspection' }
export const PRIORITY = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' }

export const delayText = (minutes) => {
  if (!minutes) return 'No delay'
  const h = Math.floor(minutes / 60), m = minutes % 60
  return `${[h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ')} later`
}

/** "Mon 24 Mar, 09:00" style stamp in IST. */
export const stamp = (iso) => (iso ? `${formatDate(iso)}, ${formatTime(iso)}` : '-')
export const span = (a) => (a ? `${stamp(a.start)} - ${formatTime(a.end)}` : '-')
