import { api, unwrap } from './api'

/** Manager only. params: status, farmer, search, page, page_size */
export const listInvoices = (params) => unwrap(api.get('/invoices/', { params }))
export const getInvoice = (id) => unwrap(api.get(`/invoices/${id}/`))
export const invoiceSummary = () => unwrap(api.get('/invoices/summary/'))
/** data: { amount, method: 'cash'|'upi', reference?, paid_at? } -> updated invoice. 400 'overpayment' if too much. */
export const recordPayment = (id, data) => unwrap(api.post(`/invoices/${id}/payments/`, data))
