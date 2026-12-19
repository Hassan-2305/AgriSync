import { api, unwrap } from './api'

/** params: category, status, search. Returns a plain array. */
export const listEquipment = (params) => unwrap(api.get('/equipment/', { params }))
export const getEquipment = (id) => unwrap(api.get(`/equipment/${id}/`))
export const createEquipment = (data) => unwrap(api.post('/equipment/', data))
export const updateEquipment = (id, data) => unwrap(api.patch(`/equipment/${id}/`, data))
