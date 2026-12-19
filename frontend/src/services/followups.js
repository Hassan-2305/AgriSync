import { api, unwrap } from './api'

/** Harvest -> straw-reaper follow-ups (manager only). */
export const listFollowUps = (params) => unwrap(api.get('/followups/', { params }))
/** { total, recommended, confirmed, dismissed, acres_harvested, acres_residue_completed, coverage_percent, note } */
export const followUpSummary = () => unwrap(api.get('/followups/summary/'))
/** -> { already_confirmed, booking, availability (earliest-slot text), followup } */
export const confirmFollowUp = (id, data = {}) => unwrap(api.post(`/followups/${id}/confirm/`, data))
export const dismissFollowUp = (id, note = '') => unwrap(api.post(`/followups/${id}/dismiss/`, { note }))
