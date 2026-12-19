import { api, unwrap } from './api'

export const getFleetHealth = () => unwrap(api.get('/fleet/health/'))
export const getTimeline = (equipment) => unwrap(api.get('/fleet/timeline/', { params: { equipment } }))

export const listIncidents = (params) => unwrap(api.get('/fleet/incidents/', { params }))
/** Report a breakdown. Pass a plain object, or FormData when a photo is attached. */
export const reportBreakdown = (data) => unwrap(api.post('/fleet/incidents/', data))
export const getRecoveryProposal = (incidentId) => unwrap(api.get(`/fleet/incidents/${incidentId}/recovery-proposal/`))
export const buildRecoveryProposal = (incidentId, done_quantities) => unwrap(api.post(`/fleet/incidents/${incidentId}/recovery-proposal/`, { done_quantities }))
export const setIncidentStatus = (id, status, mechanic_notes) => unwrap(api.post(`/fleet/incidents/${id}/set-status/`, { status, mechanic_notes }))
export const resolveIncident = (id, data) => unwrap(api.post(`/fleet/incidents/${id}/resolve/`, data))
export const approveProposal = (id) => unwrap(api.post(`/fleet/recovery-proposals/${id}/approve/`))
export const rejectProposal = (id) => unwrap(api.post(`/fleet/recovery-proposals/${id}/reject/`))

export const listWorkOrders = (params) => unwrap(api.get('/fleet/work-orders/', { params }))
export const createWorkOrder = (data) => unwrap(api.post('/fleet/work-orders/', data))
export const updateWorkOrder = (id, data) => unwrap(api.patch(`/fleet/work-orders/${id}/`, data))
export const startRepair = (id) => unwrap(api.post(`/fleet/work-orders/${id}/start-repair/`))
export const completeWorkOrder = (id, data) => unwrap(api.post(`/fleet/work-orders/${id}/complete/`, data))
export const cancelWorkOrder = (id) => unwrap(api.post(`/fleet/work-orders/${id}/cancel/`))

export const listParts = (params) => unwrap(api.get('/fleet/spare-parts/', { params }))
export const createPart = (data) => unwrap(api.post('/fleet/spare-parts/', data))
export const addStock = (id, quantity, note) => unwrap(api.post(`/fleet/spare-parts/${id}/add-stock/`, { quantity, note }))
export const consumePart = (id, quantity, note) => unwrap(api.post(`/fleet/spare-parts/${id}/consume/`, { quantity, note }))
export const adjustPart = (id, new_count, note) => unwrap(api.post(`/fleet/spare-parts/${id}/adjust/`, { new_count, note }))
export const listMovements = (params) => unwrap(api.get('/fleet/stock-movements/', { params }))
