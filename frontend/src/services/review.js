import { api, unwrap } from './api'

/** Manager review queue: recorded field work that needs a billing decision + offline entries that could not be applied. */
export const listReviewExecutions = (params) => unwrap(api.get('/fieldwork/executions/', { params }))
export const verifyExecution = (id, data) => unwrap(api.post(`/fieldwork/executions/${id}/verify/`, data))
export const listSyncConflicts = (params) => unwrap(api.get('/fieldwork/sync-conflicts/', { params }))
export const resolveSyncConflict = (id) => unwrap(api.post(`/fieldwork/sync-conflicts/${id}/resolve/`))
