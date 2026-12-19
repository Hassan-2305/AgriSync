import { api, unwrap } from './api'

/** params: date_from, date_to (YYYY-MM-DD), equipment, operator, booking. Returns a plain array. */
export const listReservations = (params) => unwrap(api.get('/scheduling/reservations/', { params }))
/** Auto-schedule all pending bookings, or only booking_ids. Returns { total, scheduled, unscheduled, results[] } */
export const autoAllocate = (bookingIds) => unwrap(api.post('/scheduling/auto-allocate/', bookingIds ? { booking_ids: bookingIds } : {}))
