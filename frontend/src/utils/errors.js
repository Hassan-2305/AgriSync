// Backend error shape: { error: { code, message, details } }
export const errorMessage = (err, fallback = 'Something went wrong. Please try again.') => {
  if (!err) return fallback
  const apiError = err.response?.data?.error
  if (apiError?.message) return apiError.message
  if (err.code === 'ERR_NETWORK') return 'Cannot reach the server. Check that the backend is running.'
  return err.message || fallback
}

export const errorCode = (err) => err?.response?.data?.error?.code

/**
 * Validation errors -> { field: "first message" } for inline form errors.
 * Non-field errors are returned under the key "_form".
 */
export const fieldErrors = (err) => {
  const apiError = err?.response?.data?.error
  if (apiError?.code !== 'validation_error' || !apiError.details) return {}
  const out = {}
  const details = apiError.details
  if (Array.isArray(details)) return { _form: details.join(' ') }
  Object.entries(details).forEach(([field, msgs]) => {
    const text = Array.isArray(msgs) ? msgs.join(' ') : typeof msgs === 'string' ? msgs : JSON.stringify(msgs)
    out[field === 'non_field_errors' ? '_form' : field] = text
  })
  return out
}
