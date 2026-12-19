import { api, unwrap } from './api'

/** params: date_from, date_to (YYYY-MM-DD), equipment, operator, booking. Returns a plain array. */
export const listReservations = (params) => unwrap(api.get('/scheduling/reservations/', { params }))
/** Auto-schedule all pending bookings, or only booking_ids. Returns { total, scheduled, unscheduled, results[] } */
export const autoAllocate = (bookingIds) => unwrap(api.post('/scheduling/auto-allocate/', bookingIds ? { booking_ids: bookingIds } : {}))

/** One call for the whole board: reservations, travel buffers, leave, fair queue, conflicts, config. */
export const getBoard = (params) => unwrap(api.get('/scheduling/board/', { params }))
/** Autopilot recommendations built from live data (manager only). */
export const getAutopilot = () => unwrap(api.get('/scheduling/autopilot/'))
/** PREVIEW: proposed plan with explanations. Writes nothing. Returns { id, summary, items[] } */
export const previewPlan = (bookingIds) => unwrap(api.post('/scheduling/preview/', bookingIds ? { booking_ids: bookingIds } : {}))
/** Approve a previewed plan. Every item is re-validated server-side. Returns plan with result{applied[], failed[]} */
export const applyPlan = (planId, bookingIds) => unwrap(api.post('/scheduling/apply/', { plan_id: planId, ...(bookingIds ? { booking_ids: bookingIds } : {}) }))
/** Dry-run of a move: { booking, start?, equipment_ids?, operator_id? } -> { valid, issues[], proposed } */
export const validateMove = (data) => unwrap(api.post('/scheduling/validate-move/', data))
export const rescheduleBooking = (data) => unwrap(api.post('/scheduling/reschedule/', data))
export const listLeaves = () => unwrap(api.get('/scheduling/leaves/'))
export const createLeave = (data) => unwrap(api.post('/scheduling/leaves/', data))
export const deleteLeave = (id) => unwrap(api.delete(`/scheduling/leaves/${id}/`))
export const getSchedulingConfig = () => unwrap(api.get('/scheduling/config/'))
export const updateSchedulingConfig = (data) => unwrap(api.patch('/scheduling/config/', data))
