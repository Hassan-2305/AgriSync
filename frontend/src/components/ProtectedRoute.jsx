import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../services/auth'

/** Wrap routes that need a login. managerOnly pages bounce operators back to the dashboard. */
export function ProtectedRoute({ managerOnly = false }) {
  const { isAuthenticated, isManager } = useAuth()
  const location = useLocation()
  if (!isAuthenticated) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  if (managerOnly && !isManager) return <Navigate to="/" replace />
  return <Outlet />
}
