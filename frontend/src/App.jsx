import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './services/auth'
import { ProtectedRoute } from './components/ProtectedRoute'
import { Toaster } from './components/ui'
import { AppShell } from './layouts/AppShell'
import LoginPage from './pages/LoginPage'
import DashboardPage from './pages/DashboardPage'
import FarmersPage from './pages/FarmersPage'
import EquipmentPage from './pages/EquipmentPage'
import OperatorsPage from './pages/OperatorsPage'
import BookingsPage from './pages/BookingsPage'
import SchedulingPage from './pages/SchedulingPage'
import BillingPage from './pages/BillingPage'
import SettingsPage from './pages/SettingsPage'
import NotFoundPage from './pages/NotFoundPage'

// To add a page: create it in src/pages, import it here, add a <Route>, and add a nav entry in utils/constants.js.
export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Toaster />
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<ProtectedRoute />}>
            <Route element={<AppShell />}>
              <Route index element={<DashboardPage />} />
              <Route path="bookings" element={<BookingsPage />} />
              <Route path="scheduling" element={<SchedulingPage />} />
              <Route path="equipment" element={<EquipmentPage />} />
              <Route path="operators" element={<OperatorsPage />} />
              <Route path="farmers" element={<FarmersPage />} />
              <Route element={<ProtectedRoute managerOnly />}>
                <Route path="billing" element={<BillingPage />} />
                <Route path="settings" element={<SettingsPage />} />
              </Route>
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
