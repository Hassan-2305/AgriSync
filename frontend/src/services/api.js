import axios from 'axios'
import { toast } from 'sonner'

const ACCESS = 'kf_access'
const REFRESH = 'kf_refresh'

export const tokens = {
  get access() { return localStorage.getItem(ACCESS) },
  get refresh() { return localStorage.getItem(REFRESH) },
  set({ access, refresh }) {
    if (access) localStorage.setItem(ACCESS, access)
    if (refresh) localStorage.setItem(REFRESH, refresh)
  },
  clear() {
    localStorage.removeItem(ACCESS)
    localStorage.removeItem(REFRESH)
    localStorage.removeItem('kf_user')
  },
}

// The Vite dev server proxies /api to Django, so a relative base URL is all we need.
export const api = axios.create({ baseURL: '/api/v1', headers: { 'Content-Type': 'application/json' } })

api.interceptors.request.use((config) => {
  if (tokens.access) config.headers.Authorization = `Bearer ${tokens.access}`
  return config
})

// Single-flight refresh: concurrent 401s share one refresh request.
let refreshing = null
const refreshAccessToken = () => {
  if (!refreshing) {
    refreshing = axios.post('/api/v1/auth/refresh/', { refresh: tokens.refresh })
      .then((res) => { tokens.set({ access: res.data.access, refresh: res.data.refresh }); return res.data.access })
      .finally(() => { refreshing = null })
  }
  return refreshing
}

const isAuthCall = (url = '') => url.includes('/auth/login/') || url.includes('/auth/refresh/')

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config
    if (error.response?.status !== 401 || !original || original._retried || isAuthCall(original.url)) throw error
    if (!tokens.refresh) throw error
    original._retried = true
    try {
      const access = await refreshAccessToken()
      original.headers.Authorization = `Bearer ${access}`
      return api(original)
    } catch {
      tokens.clear()
      toast.error('Session expired. Please sign in again.')
      if (window.location.pathname !== '/login') window.location.assign('/login')
      throw error
    }
  },
)

/** Unwrap response.data so services return plain data. */
export const unwrap = (promise) => promise.then((res) => res.data)
