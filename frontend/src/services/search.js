import { api, unwrap } from './api'

/** GET /search/?q= -> { query, total, groups: [{ key, label, items: [{ id, title, subtitle, link }] }] } */
export const globalSearch = (q, { limit = 5, signal } = {}) => unwrap(api.get('/search/', { params: { q, limit }, signal }))
