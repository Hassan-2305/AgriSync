import { Footprints, MessageCircle, PhoneCall, PhoneMissed, Users, UserRound } from 'lucide-react'
import { Badge } from '../ui'
import { cn } from '../../utils/cn'

export const SOURCES = {
  phone_call: { label: 'Phone call', icon: PhoneCall },
  missed_call: { label: 'Missed call', icon: PhoneMissed },
  whatsapp: { label: 'WhatsApp', icon: MessageCircle },
  walk_in: { label: 'Walk-in', icon: Footprints },
  village_rep: { label: 'Village rep', icon: UserRound },
  farmer_group: { label: 'Farmer group', icon: Users },
}

export const REQUEST_STATUS = {
  new: { label: 'New', tone: 'info' },
  follow_up: { label: 'Follow up', tone: 'warning' },
  contacted: { label: 'Contacted', tone: 'brand' },
  converted: { label: 'Converted', tone: 'success' },
  closed: { label: 'Closed', tone: 'neutral' },
}

export const REQUEST_STATUS_ORDER = ['new', 'follow_up', 'contacted', 'converted', 'closed']

export function SourceIcon({ source, className, withLabel }) {
  const meta = SOURCES[source] || SOURCES.phone_call
  const Icon = meta.icon
  return (
    <span className={cn('inline-flex items-center gap-1.5', className)} title={meta.label}>
      <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full', source === 'missed_call' ? 'bg-danger-soft text-danger' : 'bg-forest-50 text-forest-700')}>
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      {withLabel ? <span className="text-xs font-semibold text-ink-soft">{meta.label}</span> : <span className="sr-only">{meta.label}</span>}
    </span>
  )
}

export function RequestStatusBadge({ status }) {
  const meta = REQUEST_STATUS[status] || { label: status, tone: 'neutral' }
  return <Badge tone={meta.tone} dot>{meta.label}</Badge>
}
