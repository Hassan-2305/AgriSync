import { api, unwrap } from './api'

export const getDashboard = () => unwrap(api.get('/dashboard/'))
