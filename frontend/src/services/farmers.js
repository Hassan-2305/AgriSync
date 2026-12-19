import { api, unwrap } from './api'

export const listFarmers = (params) => unwrap(api.get('/farmers/', { params }))
export const getFarmer = (id) => unwrap(api.get(`/farmers/${id}/`))
export const createFarmer = (data) => unwrap(api.post('/farmers/', data))
export const updateFarmer = (id, data) => unwrap(api.patch(`/farmers/${id}/`, data))
/** DELETE is a soft deactivate; returns the farmer with is_active=false. */
export const deactivateFarmer = (id) => unwrap(api.delete(`/farmers/${id}/`))
export const reactivateFarmer = (id) => unwrap(api.post(`/farmers/${id}/reactivate/`))
