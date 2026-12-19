import { api, unwrap } from './api'

export const listOperators = (params) => unwrap(api.get('/operators/', { params }))
export const getOperator = (id) => unwrap(api.get(`/operators/${id}/`))
export const createOperator = (data) => unwrap(api.post('/operators/', data))
export const updateOperator = (id, data) => unwrap(api.patch(`/operators/${id}/`, data))
