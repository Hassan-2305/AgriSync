import { api, unwrap } from './api'

/** range = { range: 'month', start?, end? }  -> query params understood by every analytics endpoint */
export const rangeParams = (r) => (r.range === 'custom' ? { range: 'custom', start: r.start, end: r.end } : { range: r.range })

export const getProfitability = (params) => unwrap(api.get('/analytics/profitability/', { params }))
export const getVillageReport = (params) => unwrap(api.get('/analytics/villages/', { params }))
export const getServiceReport = (params) => unwrap(api.get('/analytics/services/', { params }))
export const getCropReport = (params) => unwrap(api.get('/analytics/crops/', { params }))
export const getSeasonalReport = (params) => unwrap(api.get('/analytics/seasonal/', { params }))
export const getServiceLevels = (params) => unwrap(api.get('/analytics/service-levels/', { params }))
export const getDowntime = (params) => unwrap(api.get('/analytics/downtime/', { params }))
export const getDrilldown = (params) => unwrap(api.get('/analytics/drilldown/', { params }))

/** Downloads a CSV report (authenticated request -> blob -> temporary link). */
export async function downloadCsv(report, params) {
  const res = await api.get(`/analytics/export/${report}/`, { params, responseType: 'blob' })
  const name = /filename="([^"]+)"/.exec(res.headers['content-disposition'] || '')?.[1] || `krishiflow-${report}.csv`
  const url = URL.createObjectURL(res.data)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

// Action centre
export const getActions = (params) => unwrap(api.get('/actions/', { params }))
export const getActionSummary = () => unwrap(api.get('/actions/summary/'))
export const acknowledgeAction = (key, note = '') => unwrap(api.post('/actions/acknowledge/', { key, note }))
export const resolveAction = (key, note = '') => unwrap(api.post('/actions/resolve/', { key, note }))
export const snoozeAction = (key, hours, note = '') => unwrap(api.post('/actions/snooze/', { key, hours, note }))
export const reopenAction = (key) => unwrap(api.post('/actions/reopen/', { key }))
