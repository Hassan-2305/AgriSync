import { api, unwrap } from './api'

const multipart = { headers: { 'Content-Type': 'multipart/form-data' } }

export const listToolUnits = () => unwrap(api.get('/tool-units/'))
export const toolHistory = (id) => unwrap(api.get(`/tool-units/${id}/history/`))
export const setToolStatus = (id, status, condition_notes) => unwrap(api.post(`/tool-units/${id}/set-status/`, { status, condition_notes }))
export const listToolRentals = (params) => unwrap(api.get('/tool-rentals/', { params }))
export const whoHasWhat = () => unwrap(api.get('/tool-rentals/who-has-what/'))
export const toolSummary = () => unwrap(api.get('/tool-rentals/summary/'))
export const toolPolicy = () => unwrap(api.get('/tool-policy/'))
export const settlementPreview = (id, damage_amount) =>
  unwrap(api.get(`/tool-rentals/${id}/settlement-preview/`, { params: damage_amount ? { damage_amount } : {} }))
export const chaseDraft = (id) => unwrap(api.get(`/tool-rentals/${id}/chase/`))

/** data = plain object; photos / damage_photos = File[] -> sent as multipart. */
const toForm = (data, files = {}) => {
  const fd = new FormData()
  Object.entries(data).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') fd.append(k, v) })
  Object.entries(files).forEach(([k, list]) => (list || []).forEach((f) => fd.append(k, f)))
  return fd
}
export const checkoutTool = (data, photos) => unwrap(api.post('/tool-rentals/', toForm(data, { photos }), multipart))
export const returnTool = (id, data, photos, damage_photos) =>
  unwrap(api.post(`/tool-rentals/${id}/return/`, toForm(data, { photos, damage_photos }), multipart))
export const settleRental = (id, data) => unwrap(api.post(`/tool-rentals/${id}/settle/`, data))
export const payBalance = (id, data) => unwrap(api.post(`/tool-rentals/${id}/pay-balance/`, data))
export const markUnreachable = (id, note) => unwrap(api.post(`/tool-rentals/${id}/mark-unreachable/`, { note }))
export const writeOffRental = (id, data) => unwrap(api.post(`/tool-rentals/${id}/write-off/`, data))
export const getToolRental = (id) => unwrap(api.get(`/tool-rentals/${id}/`))
