import { api } from './api'

/** Operations map data: depot, villages, fields, scheduled jobs, breakdowns. Locations are scheduled/last-reported, never live GPS. */
export const getMapOverview = (days = 3) => api.get('/geo/map-overview/', { params: { days } }).then((r) => r.data)
export const getFieldGeo = (id) => api.get(`/geo/fields/${id}/`).then((r) => r.data)
export const saveFieldBoundary = (id, geometry) => api.put(`/geo/fields/${id}/`, { geometry }).then((r) => r.data)
export const deleteFieldBoundary = (id) => api.delete(`/geo/fields/${id}/`)
export const validateBoundary = (geometry) => api.post('/geo/validate-geometry/', { geometry }).then((r) => r.data)
