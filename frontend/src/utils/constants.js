import {
  LayoutDashboard, CalendarCheck, CalendarRange, Tractor, UserCog, Users, ReceiptText, Settings,
} from 'lucide-react'

/** Tones map to Badge / StatusBadge colours: success | warning | danger | info | neutral | brand */
export const BOOKING_STATUS = {
  pending: { label: 'Pending', tone: 'warning' },
  scheduled: { label: 'Scheduled', tone: 'info' },
  in_progress: { label: 'In progress', tone: 'brand' },
  completed: { label: 'Completed', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
}

export const INVOICE_STATUS = {
  unpaid: { label: 'Unpaid', tone: 'danger' },
  partial: { label: 'Partly paid', tone: 'warning' },
  paid: { label: 'Paid', tone: 'success' },
}

export const EQUIPMENT_STATUS = {
  available: { label: 'Available', tone: 'success' },
  in_use: { label: 'In use', tone: 'brand' },
  maintenance: { label: 'Maintenance', tone: 'warning' },
  out_of_service: { label: 'Out of service', tone: 'danger' },
}

export const ALERT_LEVEL = {
  danger: { tone: 'danger' },
  warning: { tone: 'warning' },
  info: { tone: 'info' },
}

export const EQUIPMENT_CATEGORIES = {
  tractor: 'Tractor',
  rotavator: 'Rotavator',
  seed_drill: 'Seed drill',
  combine_harvester: 'Combine harvester',
  straw_reaper: 'Straw reaper',
  small_tool: 'Small tool',
}

export const BILLING_UNITS = { hour: 'per hour', acre: 'per acre', day: 'per day' }
export const PAYMENT_METHODS = { cash: 'Cash', upi: 'UPI' }

/** Chart / stacked-bar colours (all pass 3:1 on white). */
export const CHART_COLORS = {
  inUse: '#173D2D',
  available: '#729B50',
  maintenance: '#D6A354',
  outOfService: '#B4432F',
  created: '#D6A354',
  completed: '#173D2D',
}

/** Sidebar navigation. `managerOnly` items are hidden for operators. */
export const NAV_GROUPS = [
  { label: 'Operations', items: [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/bookings', label: 'Bookings', icon: CalendarCheck },
    { to: '/scheduling', label: 'Scheduling', icon: CalendarRange },
  ] },
  { label: 'Fleet & people', items: [
    { to: '/equipment', label: 'Equipment', icon: Tractor },
    { to: '/operators', label: 'Operators', icon: UserCog },
    { to: '/farmers', label: 'Farmers', icon: Users },
  ] },
  { label: 'Finance', items: [
    { to: '/billing', label: 'Billing', icon: ReceiptText, managerOnly: true },
  ] },
  { label: 'System', items: [
    { to: '/settings', label: 'Settings', icon: Settings, managerOnly: true },
  ] },
]

export const PAGE_TITLES = {
  '/': 'Dashboard', '/bookings': 'Bookings', '/scheduling': 'Scheduling', '/equipment': 'Equipment',
  '/operators': 'Operators', '/farmers': 'Farmers', '/billing': 'Billing', '/settings': 'Settings',
}
