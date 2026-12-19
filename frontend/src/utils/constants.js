import {
  LayoutDashboard, CalendarCheck, CalendarRange, Tractor, UserCog, Users, ReceiptText, Settings,
  Inbox, Bell, ClipboardCheck, Map, CloudRain, Wrench, Hammer, Fuel, BookOpen, Wallet, Landmark, BarChart3, FlaskConical,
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
  breakdown: { label: 'Breakdown', tone: 'danger' },
  under_repair: { label: 'Under repair', tone: 'warning' },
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
    { to: '/actions', label: 'Action centre', icon: Bell },
    { to: '/inbox', label: 'Request inbox', icon: Inbox, managerOnly: true },
    { to: '/bookings', label: 'Bookings', icon: CalendarCheck },
    { to: '/scheduling', label: 'Dispatch', icon: CalendarRange },
    { to: '/review', label: 'Review queue', icon: ClipboardCheck, managerOnly: true },
  ] },
  { label: 'Field intelligence', items: [
    { to: '/map', label: 'Field map', icon: Map },
    { to: '/weather', label: 'Weather', icon: CloudRain },
  ] },
  { label: 'Fleet & people', items: [
    { to: '/equipment', label: 'Equipment', icon: Tractor },
    { to: '/fleet', label: 'Fleet health', icon: Wrench },
    { to: '/tools', label: 'Tool rentals', icon: Hammer },
    { to: '/fuel', label: 'Fuel log', icon: Fuel, managerOnly: true },
    { to: '/operators', label: 'Operators', icon: UserCog },
    { to: '/farmers', label: 'Farmers', icon: Users },
  ] },
  { label: 'Finance', items: [
    { to: '/billing', label: 'Billing', icon: ReceiptText, managerOnly: true },
    { to: '/khata', label: 'Digital Khata', icon: BookOpen, managerOnly: true },
    { to: '/payroll', label: 'Wages', icon: Wallet, managerOnly: true },
    { to: '/equipment-finance', label: 'Equipment finance', icon: Landmark, managerOnly: true },
  ] },
  { label: 'Insights', items: [
    { to: '/analytics', label: 'Analytics', icon: BarChart3, managerOnly: true },
    { to: '/simulator', label: 'Simulator', icon: FlaskConical, managerOnly: true },
  ] },
  { label: 'System', items: [
    { to: '/settings', label: 'Settings', icon: Settings, managerOnly: true },
  ] },
]

export const PAGE_TITLES = {
  '/': 'Dashboard', '/actions': 'Action centre', '/inbox': 'Request inbox', '/bookings': 'Bookings', '/scheduling': 'Dispatch', '/review': 'Review queue',
  '/map': 'Field map', '/weather': 'Weather', '/equipment': 'Equipment', '/fleet': 'Fleet health', '/tools': 'Tool rentals',
  '/fuel': 'Fuel log', '/operators': 'Operators', '/farmers': 'Farmers', '/billing': 'Billing', '/khata': 'Digital Khata',
  '/payroll': 'Wages', '/equipment-finance': 'Equipment finance', '/analytics': 'Analytics', '/simulator': 'Simulator', '/settings': 'Settings',
}
