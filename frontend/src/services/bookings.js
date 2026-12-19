import { api, unwrap } from './api'

export const listBookings = (params) => unwrap(api.get('/bookings/', { params }))
export const getBooking = (id) => unwrap(api.get(`/bookings/${id}/`))
export const createBooking = (data) => unwrap(api.post('/bookings/', data))
/** Only allowed while the booking is pending. */
export const updateBooking = (id, data) => unwrap(api.patch(`/bookings/${id}/`, data))
/** Live price preview: { billing_unit, rate, quantity, estimated_amount, estimated_duration_hours, requirements } */
export const estimateBooking = (service, quantity) => unwrap(api.get('/bookings/estimate/', { params: { service, quantity } }))

// Workflow actions. schedule may reject with 409 { error: { code: 'no_capacity', message } }.
export const scheduleBooking = (id, start) => unwrap(api.post(`/bookings/${id}/schedule/`, start ? { start } : {}))
export const startBooking = (id, data = {}) => unwrap(api.post(`/bookings/${id}/start/`, data))
export const completeBooking = (id, data) => unwrap(api.post(`/bookings/${id}/complete/`, data))
export const cancelBooking = (id) => unwrap(api.post(`/bookings/${id}/cancel/`))
