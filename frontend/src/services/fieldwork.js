import { api, unwrap } from './api'

// ---- operator (own jobs only) ----
// `u` (user id) is part of the URL so the service worker's cache of the job list can never be shared between accounts.
export const fetchMyJobs = (userId) => unwrap(api.get('/fieldwork/jobs/', { params: { u: userId } }))
export const syncOperations = (operations) => unwrap(api.post('/fieldwork/sync/', { operations }, { timeout: 60000 }))

// ---- manager: fuel register ----
export const listFuelLogs = (params) => unwrap(api.get('/fuel-logs/', { params }))
export const createFuelLog = (data) => unwrap(api.post('/fuel-logs/', data))
export const fuelSummary = (params) => unwrap(api.get('/fuel-logs/summary/', { params }))
export const fuelFlagged = (params) => unwrap(api.get('/fuel-logs/flagged/', { params }))
export const reviewFuelLog = (id, data) => unwrap(api.post(`/fuel-logs/${id}/review/`, data))

// ---- manager: recorded field work ----
export const listExecutions = (params) => unwrap(api.get('/fieldwork/executions/', { params }))
export const verifyExecution = (id, data) => unwrap(api.post(`/fieldwork/executions/${id}/verify/`, data))
export const listSyncConflicts = () => unwrap(api.get('/fieldwork/sync-conflicts/'))
