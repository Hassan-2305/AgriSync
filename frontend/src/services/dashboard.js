import { api, unwrap } from './api'

/** params = { range: 'today'|'week'|'month'|'season'|'custom', start?, end? }  (defaults to this month on the server) */
export const getDashboard = (params) => unwrap(api.get('/dashboard/', { params }))
