/**
 * Optimistic local effect of a queued operation, so the phone keeps working while offline.
 * The server remains the source of truth: after a successful sync the cached job is replaced by the server's version.
 */
const num = (v) => (v === '' || v == null ? null : Number(v))

export function applyLocal(job, op) {
  const next = structuredClone(job)
  const ex = next.execution
  const p = op.payload || {}
  switch (op.type) {
    case 'start':
      next.status = 'in_progress'
      next.execution = {
        status: 'running', start_at: op.timestamp, end_at: null, meter_start: num(p.meter_start), meter_end: null,
        actual_acres: null, engine_hours: 0, productive_hours: 0, downtime_hours: 0, downtime_minutes_closed: 0,
        paused_since: null, pause_reason: '', photos: [], fuel_litres: 0, farmer_confirmed: false, confirmed_by_name: '',
        needs_review: false, review_note: '',
      }
      break
    case 'pause':
      if (ex?.status === 'running') Object.assign(ex, { status: 'paused', paused_since: op.timestamp, pause_reason: p.reason || 'Paused' })
      break
    case 'resume':
      if (ex?.status === 'paused') {
        const mins = Math.max(0, Math.round((new Date(op.timestamp) - new Date(ex.paused_since)) / 60000))
        Object.assign(ex, { status: 'running', paused_since: null, pause_reason: '', downtime_minutes_closed: (ex.downtime_minutes_closed || 0) + mins })
      }
      break
    case 'downtime':
      if (ex) ex.downtime_minutes_closed = (ex.downtime_minutes_closed || 0) + Number(p.minutes || 0)
      break
    case 'fuel':
      if (ex) ex.fuel_litres = Number(ex.fuel_litres || 0) + Number(p.litres || 0)
      break
    case 'breakdown':
      if (ex?.status === 'running') Object.assign(ex, { status: 'paused', paused_since: op.timestamp, pause_reason: 'Breakdown reported' })
      break
    case 'complete':
      if (ex) {
        if (ex.status === 'paused') {
          const mins = Math.max(0, Math.round((new Date(op.timestamp) - new Date(ex.paused_since)) / 60000))
          ex.downtime_minutes_closed = (ex.downtime_minutes_closed || 0) + mins
          ex.paused_since = null
        }
        ex.downtime_minutes_closed = (ex.downtime_minutes_closed || 0) + Number(p.downtime_minutes || 0)
        Object.assign(ex, { status: 'completed', end_at: op.timestamp, meter_end: num(p.meter_end), actual_acres: num(p.actual_acres) })
        const total = (new Date(op.timestamp) - new Date(ex.start_at)) / 3600000
        ex.productive_hours = Math.max(0, +(total - ex.downtime_minutes_closed / 60).toFixed(2))
        ex.downtime_hours = +(ex.downtime_minutes_closed / 60).toFixed(2)
        ex.engine_hours = ex.meter_end != null && ex.meter_start != null ? +(ex.meter_end - ex.meter_start).toFixed(2) : 0
      }
      break
    case 'confirm':
      if (ex) Object.assign(ex, { farmer_confirmed: true, confirmed_by_name: p.name })
      break
    case 'photo':
      if (ex) ex.photos = [...(ex.photos || []), { id: `local-${op.op_id}`, url: p.image_data, kind: p.kind, taken_at: op.timestamp, local: true }]
      break
    default:
  }
  return next
}
