import { api, unwrap } from './api'

// Fields
export const listFields = (params) => unwrap(api.get('/fields/', { params }))
export const createField = (data) => unwrap(api.post('/fields/', data))
export const updateField = (id, data) => unwrap(api.patch(`/fields/${id}/`, data))
export const previewConversion = (params) => unwrap(api.get('/fields/convert/', { params }))
export const createCropRecord = (data) => unwrap(api.post('/crop-records/', data))

// Request inbox
export const listRequests = (params) => unwrap(api.get('/requests/', { params }))
export const getRequest = (id) => unwrap(api.get(`/requests/${id}/`))
export const createRequest = (data) => unwrap(api.post('/requests/', data))
export const updateRequest = (id, data) => unwrap(api.patch(`/requests/${id}/`, data))
export const requestCounts = () => unwrap(api.get('/requests/counts/'))
export const setRequestStatus = (id, status, note = '') => unwrap(api.post(`/requests/${id}/set-status/`, { status, note }))
export const addRequestNote = (id, note) => unwrap(api.post(`/requests/${id}/note/`, { note }))
export const convertRequest = (id, data = {}) => unwrap(api.post(`/requests/${id}/convert/`, data))

// Groups
export const listGroups = (params) => unwrap(api.get('/farmer-groups/', { params }))
export const createGroup = (data) => unwrap(api.post('/farmer-groups/', data))
export const addGroupMember = (id, farmer) => unwrap(api.post(`/farmer-groups/${id}/add-member/`, { farmer }))
export const removeGroupMember = (id, farmer) => unwrap(api.post(`/farmer-groups/${id}/remove-member/`, { farmer }))
export const setGroupRate = (id, data) => unwrap(api.post(`/farmer-groups/${id}/set-rate/`, data))
export const bookForGroup = (id, data) => unwrap(api.post(`/farmer-groups/${id}/book/`, data))

// Farmer profile + message drafts
export const getFarmerProfile = (id) => unwrap(api.get(`/farmers/${id}/profile/`))
export const getConfirmationMessage = (bookingId, lang) => unwrap(api.get(`/bookings/${bookingId}/confirmation-message/`, { params: { lang } }))
