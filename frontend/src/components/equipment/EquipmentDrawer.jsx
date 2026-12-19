import { Link2, Pencil } from 'lucide-react'
import { Badge, Button, Drawer } from '../ui'
import { ServiceMeter } from './ServiceMeter'
import { ServiceGauge } from './ServiceGauge'
import { CategoryIcon } from './CategoryIcon'
import { ATTACHMENT_CATEGORIES, HATCH, displayStatus, hasHours, isDown, maintenanceActions } from './equipmentUtils'
import { formatDate, formatNumber, formatTime } from '../../utils/format'

function Row({ label, children }) {
  return <div className="min-w-0"><dt className="micro-label">{label}</dt><dd className="mt-0.5 text-sm">{children || '-'}</dd></div>
}

/**
 * Detail drawer. `equipment` comes from the already-loaded list (so it refreshes after edits);
 * `all` is the whole fleet, used to resolve compatible tractor names / attachments.
 */
export function EquipmentDrawer({ equipment: e, all, isManager, onClose, onEdit, onChangeStatus }) {
  const status = e && displayStatus(e)
  const tractorsFor = e ? all.filter((x) => e.compatible_tractors.includes(x.id)) : []
  // For a tractor: attachments that list it as compatible (worked out here from the list).
  const attachmentsFor = e?.category === 'tractor' ? all.filter((x) => x.compatible_tractors.includes(e.id)) : []
  const isAttachment = !!e && ATTACHMENT_CATEGORIES.includes(e.category)

  return (
    <Drawer
      open={!!e} onOpenChange={(o) => !o && onClose()} title={e ? `${e.code} - ${e.name}` : 'Equipment'} description={e?.category_label}
      actions={isManager && e && <Button variant="secondary" size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => onEdit(e)}>Edit</Button>}
    >
      {e && (
        <div className="space-y-px">
          <section className="space-y-5 border-b border-stone-200 bg-white p-5">
            <div className="-m-5 mb-0 flex items-center gap-4 border-b border-stone-200 p-5" style={isDown(e) ? { backgroundImage: HATCH } : undefined}>
              {hasHours(e) ? <ServiceGauge equipment={e} size={96} dim={isDown(e)} /> : <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-forest-50 text-forest-500"><CategoryIcon category={e.category} className="h-7 w-7" /></span>}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={status.tone} dot>{status.label}</Badge>
                  {e.in_use_now && e.status !== 'available' && <Badge tone="warning">{e.status_label}</Badge>}
                </div>
                <p className="font-kpi mt-2 text-2xl leading-none">{e.code}</p>
                <p className="mt-1 truncate text-sm text-ink-muted">{e.category_label}{e.brand_model ? ` - ${e.brand_model}` : ''}</p>
              </div>
            </div>
            <ServiceMeter equipment={e} />
            <dl className="grid grid-cols-2 gap-4">
              <Row label="Category">{e.category_label}</Row>
              <Row label="Brand / model">{e.brand_model}</Row>
              <Row label="Engine hours">{e.engine_hours != null && <span className="num">{formatNumber(e.engine_hours)} h</span>}</Row>
              <Row label="Next service at">{e.next_service_hours != null && <span className="num">{formatNumber(e.next_service_hours)} h</span>}</Row>
              <Row label="Added">{formatDate(e.created_at)}</Row>
            </dl>
            {e.notes && <p className="rounded bg-stone-100 px-3 py-2 text-sm text-ink-soft">{e.notes}</p>}
            {isManager && (
              <div className="flex flex-wrap gap-2">
                {maintenanceActions(e).map((a) => (
                  <Button key={a.status} size="sm" variant={a.status === 'available' ? 'primary' : 'secondary'} onClick={() => onChangeStatus(e, a.status)}>{a.label}</Button>
                ))}
              </div>
            )}
          </section>

          {(isAttachment || attachmentsFor.length > 0) && (
            <section className="border-b border-stone-200 bg-white p-5">
              <h3 className="micro-label flex items-center gap-1.5"><Link2 className="h-3.5 w-3.5" aria-hidden />{isAttachment ? 'Compatible tractors' : 'Attachments this tractor can pull'}</h3>
              {isAttachment ? (
                tractorsFor.length ? (
                  <ul className="mt-3 flex flex-wrap gap-2">{tractorsFor.map((t) => <li key={t.id}><Badge tone="brand">{t.code} - {t.brand_model || t.name}</Badge></li>)}</ul>
                ) : <p className="mt-2 text-sm text-warning">No tractor is marked compatible, so this attachment cannot be scheduled yet.</p>
              ) : (
                <ul className="mt-3 flex flex-wrap gap-2">{attachmentsFor.map((a) => <li key={a.id}><Badge>{a.code} - {a.category_label}</Badge></li>)}</ul>
              )}
            </section>
          )}

          <section className="bg-white">
            <h3 className="micro-label px-5 pt-5">Upcoming reservations ({e.upcoming_reservations.length})</h3>
            {e.upcoming_reservations.length === 0 ? <p className="px-5 pb-5 pt-2 text-sm text-ink-muted">Nothing booked on this machine.</p> : (
              <ul className="mt-2 divide-y divide-stone-200">
                {e.upcoming_reservations.map((r) => (
                  <li key={r.id} className="flex items-start justify-between gap-3 border-l-2 border-harvest px-5 py-3 transition-colors hover:bg-stone-50">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold"><span className="num">{r.booking_reference}</span> <span className="font-normal text-ink-muted">- {r.service_name}</span></p>
                      <p className="truncate text-xs text-ink-muted">{r.farmer_name}</p>
                    </div>
                    <p className="num shrink-0 text-right text-xs text-ink-soft">{formatDate(r.start)}<br />{formatTime(r.start)} - {formatTime(r.end)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Drawer>
  )
}
