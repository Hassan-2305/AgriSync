import { lazy, Suspense } from 'react'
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

// Feature pages are code-split so heavy ones (maps, charts) load only when opened.
const InboxPage = lazy(() => import('./pages/InboxPage'))
const ActionCenterPage = lazy(() => import('./pages/ActionCenterPage'))
const FieldMapPage = lazy(() => import('./pages/FieldMapPage'))
const WeatherPage = lazy(() => import('./pages/WeatherPage'))
const FleetHealthPage = lazy(() => import('./pages/FleetHealthPage'))
const ToolRentalsPage = lazy(() => import('./pages/ToolRentalsPage'))
const FuelPage = lazy(() => import('./pages/FuelPage'))
const KhataPage = lazy(() => import('./pages/KhataPage'))
const PayrollPage = lazy(() => import('./pages/PayrollPage'))
const EquipmentFinancePage = lazy(() => import('./pages/EquipmentFinancePage'))
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage'))
const SimulatorPage = lazy(() => import('./pages/SimulatorPage'))
const FarmerDetailPage = lazy(() => import('./pages/FarmerDetailPage'))
const OperatorWorkspacePage = lazy(() => import('./pages/OperatorWorkspacePage'))
const ReviewQueuePage = lazy(() => import('./pages/ReviewQueuePage'))

// To add a page: create it in src/pages, import it here, add a <Route>, and add a nav entry in utils/constants.js.
export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Toaster />
        <Suspense fallback={<div className="p-8 text-sm text-ink-500">Loading...</div>}>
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
              <Route path="actions" element={<ActionCenterPage />} />
              <Route path="map" element={<FieldMapPage />} />
              <Route path="weather" element={<WeatherPage />} />
              <Route path="fleet" element={<FleetHealthPage />} />
              <Route path="tools" element={<ToolRentalsPage />} />
              <Route path="farmers/:id" element={<FarmerDetailPage />} />
              <Route element={<ProtectedRoute managerOnly />}>
                <Route path="inbox" element={<InboxPage />} />
                <Route path="review" element={<ReviewQueuePage />} />
                <Route path="fuel" element={<FuelPage />} />
                <Route path="khata" element={<KhataPage />} />
                <Route path="payroll" element={<PayrollPage />} />
                <Route path="equipment-finance" element={<EquipmentFinancePage />} />
                <Route path="analytics" element={<AnalyticsPage />} />
                <Route path="simulator" element={<SimulatorPage />} />
                <Route path="billing" element={<BillingPage />} />
                <Route path="settings" element={<SettingsPage />} />
              </Route>
              <Route path="*" element={<NotFoundPage />} />
            </Route>
            {/* Dedicated mobile-first workspace for field operators (own layout, outside the manager shell) */}
            <Route path="operator" element={<OperatorWorkspacePage />} />
          </Route>
        </Routes>
        </Suspense>
      </AuthProvider>
    </BrowserRouter>
  )
}
