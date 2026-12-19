import { EQUIPMENT_STATUS } from '../../utils/constants'

export const ATTACHMENT_CATEGORIES = ['rotavator', 'seed_drill', 'straw_reaper']

/** The bar fills over the last 250 engine hours before a service is due. */
export const SERVICE_WINDOW = 250
/** Show a warning when this few hours remain. */
export const SERVICE_WARNING_HOURS = 25

/** What to show as the machine's status: "In use now" wins over the stored status. */
export const displayStatus = (e) =>
  e.in_use_now
    ? { label: 'In use now', tone: 'brand' }
    : { label: e.status_label, tone: EQUIPMENT_STATUS[e.status]?.tone ?? 'neutral' }

export const hasHours = (e) => e.engine_hours != null && e.next_service_hours != null

/** 'overdue' | 'soon' | 'ok' | null (null = machine has no hour meter) */
export const serviceState = (e) => {
  if (!hasHours(e)) return null
  if (e.hours_to_service < 0) return 'overdue'
  return e.hours_to_service <= SERVICE_WARNING_HOURS ? 'soon' : 'ok'
}

/** Quick maintenance actions available for a machine, depending on its current status. */
export const maintenanceActions = (e) => {
  const actions = []
  if (e.status !== 'maintenance') actions.push({ status: 'maintenance', label: 'Mark under maintenance' })
  if (e.status !== 'out_of_service') actions.push({ status: 'out_of_service', label: 'Mark out of service' })
  if (e.status !== 'available') actions.push({ status: 'available', label: 'Back in service' })
  return actions
}

/** Diagonal hatch used on machines that cannot work (maintenance / out of service). */
export const HATCH = 'repeating-linear-gradient(135deg, rgba(134,129,111,0.14) 0 6px, transparent 6px 12px)'

/** Compact "21 Dec, 06:00" style label for a reservation chip. */
export const isDown = (e) => ['maintenance', 'out_of_service', 'breakdown', 'under_repair'].includes(e.status)
