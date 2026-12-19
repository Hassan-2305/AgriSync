import { CalendarCheck, CalendarRange, Hammer, Inbox, Wallet, Wrench } from 'lucide-react'
import { visiblePages } from './navModel'

/**
 * Palette commands. Every entry is a plain navigation to a route that really exists; the ones with `?do=` open that
 * page's own dialog through useQuickAction() (see hooks/useQuickAction.js) - the pages themselves honour them.
 */
const ACTIONS = [
  { id: 'new-booking', detail: 'Opens the booking form', label: 'New booking', to: '/bookings?do=new', icon: CalendarCheck, keywords: 'create book job farmer service' },
  { id: 'log-request', detail: 'Opens the request form', label: 'Log a request', to: '/inbox?do=new', icon: Inbox, keywords: 'call missed whatsapp walk-in inquiry inbox' },
  { id: 'report-breakdown', detail: 'Opens the breakdown form', label: 'Report breakdown', to: '/fleet?do=breakdown', icon: Wrench, keywords: 'machine broken repair fleet tractor' },
  { id: 'record-payment', detail: 'Pick a farmer in Digital Khata', label: 'Record payment (Khata)', to: '/khata', icon: Wallet, keywords: 'money cash upi collect farmer dues' },
  { id: 'checkout-tool', detail: 'Opens the checkout form', label: 'Check out a tool', to: '/tools?do=checkout', icon: Hammer, keywords: 'sprayer pump rent lend deposit' },
  { id: 'auto-allocate', detail: 'Asks you to confirm first', label: 'Run auto-allocate', to: '/scheduling?do=allocate', icon: CalendarRange, keywords: 'schedule dispatch assign pending requests' },
]

export function buildCommands(isManager) {
  const actions = isManager ? ACTIONS.map((a) => ({ ...a, kind: 'action', hint: 'Action' })) : []
  const pages = visiblePages(isManager).map((p) => ({
    id: `page:${p.to}`, kind: 'page', label: `Go to ${p.label}`, to: p.to, icon: p.icon, hint: p.group, keywords: `${p.label} ${p.group} page open`,
  }))
  return { actions, pages }
}

export function matchCommands(list, q) {
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!tokens.length) return list
  return list.filter((c) => {
    const hay = `${c.label} ${c.keywords}`.toLowerCase()
    return tokens.every((t) => hay.includes(t))
  })
}
