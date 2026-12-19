import { api } from './api'

export const getWeatherBoard = ({ crop, refresh } = {}) =>
  api.get('/weather/board/', { params: { crop: crop || undefined, refresh: refresh ? 1 : undefined } }).then((r) => r.data)
export const getAffectedBookings = (village) => api.get('/weather/affected-bookings/', { params: { village } }).then((r) => r.data)
export const getWeatherSettings = () => api.get('/weather/settings/').then((r) => r.data)
export const updateWeatherSettings = (data) => api.patch('/weather/settings/', data).then((r) => r.data)
export const listWeatherRules = () => api.get('/weather/rules/').then((r) => r.data)
export const updateWeatherRule = (id, data) => api.patch(`/weather/rules/${id}/`, data).then((r) => r.data)
export const createWeatherRule = (data) => api.post('/weather/rules/', data).then((r) => r.data)
export const confirmFieldConditions = (data) => api.post('/weather/readiness/', data).then((r) => r.data)
export const listReadiness = (village) => api.get('/weather/readiness/', { params: { village } }).then((r) => r.data)
export const listSimulations = () => api.get('/weather/simulations/').then((r) => r.data)
export const createSimulation = (data) => api.post('/weather/simulations/', data).then((r) => r.data)
export const stopSimulation = (id) => api.patch(`/weather/simulations/${id}/`, { is_active: false }).then((r) => r.data)
export const deleteSimulation = (id) => api.delete(`/weather/simulations/${id}/`)
