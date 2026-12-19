import { api, unwrap } from './api'

/** The price list (services). GET + PATCH only. */
export const listServices = () => unwrap(api.get('/services/'))
export const updateService = (id, data) => unwrap(api.patch(`/services/${id}/`, data))
