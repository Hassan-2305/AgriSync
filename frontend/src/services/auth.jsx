import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { api, tokens, unwrap } from './api'

const AuthContext = createContext(null)
const readUser = () => {
  try { return tokens.access ? JSON.parse(localStorage.getItem('kf_user')) : null } catch { return null }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(readUser)

  const login = useCallback(async (username, password) => {
    const data = await unwrap(api.post('/auth/login/', { username, password }))
    tokens.set(data)
    localStorage.setItem('kf_user', JSON.stringify(data.user))
    setUser(data.user)
    return data.user
  }, [])

  const logout = useCallback(() => {
    // Lets the offline layer wipe this user's local field data (see src/offline/db.js) and the service worker's API cache.
    window.dispatchEvent(new Event('kf:logout'))
    tokens.clear()
    setUser(null)
  }, [])

  const value = useMemo(
    () => ({ user, role: user?.role, isManager: user?.role === 'manager', isAuthenticated: !!user, login, logout }),
    [user, login, logout],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
