import { api, unwrap } from './api'

// ---- invoices (extra actions; list/get/pay live in invoices.js)
export const addInvoiceLine = (id, data) => unwrap(api.post(`/invoices/${id}/lines/`, data))        // {kind: charge|discount, description, amount, reason}
export const addCreditNote = (id, data) => unwrap(api.post(`/invoices/${id}/credit-notes/`, data))  // {amount, reason}
export const setPaymentTerms = (id, data) => unwrap(api.post(`/invoices/${id}/terms/`, data))       // {due_date?, deferred_until_harvest?, expected_payment_date?}

// ---- Digital Khata (manager only)
export const listKhataFarmers = (params) => unwrap(api.get('/finance/khata/', { params }))
export const khataVillages = () => unwrap(api.get('/finance/khata/villages/'))
export const getKhata = (farmerId, params) => unwrap(api.get(`/finance/khata/${farmerId}/`, { params }))
export const getStatement = (farmerId, params) => unwrap(api.get(`/finance/khata/${farmerId}/statement/`, { params }))
export const getReminderDraft = (farmerId) => unwrap(api.get(`/finance/khata/${farmerId}/reminder/`))
export const logReminderSent = (farmerId, language) => unwrap(api.post(`/finance/khata/${farmerId}/reminder/`, { language }))
export const recordFarmerPayment = (farmerId, data) => unwrap(api.post(`/finance/khata/${farmerId}/payments/`, data))

// ---- wages
export const listPayPeriods = () => unwrap(api.get('/finance/payroll/periods/'))
export const createPayPeriod = (data) => unwrap(api.post('/finance/payroll/periods/', data))
export const getPeriodSummary = (id) => unwrap(api.get(`/finance/payroll/periods/${id}/summary/`))
export const generateWages = (id) => unwrap(api.post(`/finance/payroll/periods/${id}/generate/`))
export const approvePeriod = (id) => unwrap(api.post(`/finance/payroll/periods/${id}/approve/`))
export const payPeriod = (id, data) => unwrap(api.post(`/finance/payroll/periods/${id}/pay/`, data))
export const operatorEarnings = (operatorId) => unwrap(api.get(`/finance/payroll/operators/${operatorId}/earnings/`))

// ---- equipment finance & subsidy
export const listAssets = () => unwrap(api.get('/finance/assets/'))
export const createAsset = (data) => unwrap(api.post('/finance/assets/', data))
export const generateSchedule = (id) => unwrap(api.post(`/finance/assets/${id}/generate-schedule/`))
export const markEmiPaid = (id, reference = '') => unwrap(api.post(`/finance/emis/${id}/mark-paid/`, { reference }))
export const getObligations = (days = 30) => unwrap(api.get('/finance/obligations/', { params: { days } }))
export const listSubsidyClaims = () => unwrap(api.get('/finance/subsidy-claims/'))
export const createSubsidyClaim = (data) => unwrap(api.post('/finance/subsidy-claims/', data))
export const advanceSubsidy = (id, data) => unwrap(api.post(`/finance/subsidy-claims/${id}/advance/`, data))
export const setSubsidyDocument = (id, name, received) => unwrap(api.post(`/finance/subsidy-claims/${id}/document/`, { name, received }))
