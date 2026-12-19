import { Badge } from '../ui'
import { formatDateTime } from '../../utils/format'

export const STATUS_META = {
  waiting_for_threshold: { label: 'Waiting for rainfall threshold', short: 'Waiting', tone: 'neutral', bar: '#86816F' },
  potential_sowing_window: { label: 'Potential sowing window', short: 'Potential window', tone: 'info', bar: '#1F6577' },
  field_readiness_confirmation_required: { label: 'Field condition confirmation required', short: 'Confirm fields', tone: 'warning', bar: '#B9852E' },
  weather_scheduling_risk: { label: 'Weather scheduling risk', short: 'Scheduling risk', tone: 'danger', bar: '#B4432F' },
  ready_for_dispatch: { label: 'Ready for dispatch', short: 'Ready', tone: 'success', bar: '#2F6B3F' },
}

export const SOURCE_META = {
  live: { label: 'Live', tone: 'success' },
  stale: { label: 'STALE', tone: 'warning' },
  simulated: { label: 'SIMULATED', tone: 'info' },
  unavailable: { label: 'No data', tone: 'neutral' },
}

export function SourceBadge({ source }) {
  const m = SOURCE_META[source] || SOURCE_META.unavailable
  return <Badge tone={m.tone} dot>{m.label}</Badge>
}

export const StatusChip = ({ status }) => <Badge tone={STATUS_META[status].tone}>{STATUS_META[status].label}</Badge>

export function updatedText(row) {
  if (!row.fetched_at) return 'never updated'
  return `updated ${formatDateTime(row.fetched_at)}`
}
