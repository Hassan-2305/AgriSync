import { api, unwrap } from './api'

export const listVillages = () => unwrap(api.get('/villages/'))
export const listLandUnits = () => unwrap(api.get('/land-units/'))
