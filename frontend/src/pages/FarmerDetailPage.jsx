import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, BookOpen, CalendarPlus, Map as MapIcon, MapPin, MessageCircle, Phone, Plus, Sprout, Users } from 'lucide-react'
import { Badge, Button, EmptyState, ErrorState, Furrow, KpiStat, Panel, Skeleton, StatusBadge, Tabs, buttonVariants } from '../components/ui'
import { Monogram } from '../components/farmers/FarmerIdentity'
import { DuesPill } from '../components/farmers/DuesPill'
import { FieldFormDialog } from '../components/crm/FieldFormDialog'
import { ConfirmationMessageDialog } from '../components/crm/ConfirmationMessage'
import { BookingFormDialog } from '../components/bookings/BookingFormDialog'
import { useAsync } from '../hooks/useAsync'
import { useAuth } from '../services/auth'
import { getFarmerProfile } from '../services/crm'
import { listServices } from '../services/serviceCatalog'
import { listLandUnits } from '../services/villages'
import { formatDate, formatDateTime, formatINR, formatNumber, formatRelative } from '../utils/format'
import { cn } from '../utils/cn'

const TIMELINE_STYLE = { booking: 'bg-forest-400', payment: 'bg-success', request: 'bg-info', group: 'bg-harvest', field: 'bg-leaf' }

function FieldCard({ f, onEdit, isManager }) {
  return (
    <li className="rounded-md border border-stone-200 bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0"><p className="truncate font-display font-bold">{f.name}</p><p className="text-xs text-ink-muted">{f.village_name}</p></div>
        {f.crop ? <Badge tone="brand"><Sprout className="h-3 w-3" aria-hidden />{f.crop}</Badge> : <Badge>No crop set</Badge>}
      </div>
      <p className="font-kpi mt-3 text-2xl leading-none">{formatNumber(f.declared_acres)}<span className="ml-1 font-sans text-xs font-medium text-ink-muted">acres</span></p>
      <p className="num mt-1 text-xs text-ink-muted">Stated as {formatNumber(f.original_area)} {f.original_unit} at {f.conversion_factor_used} acre per {f.original_unit}</p>
      {f.mapped_acres && <p className="num text-xs text-ink-muted">Mapped estimate {formatNumber(f.mapped_acres)} acres</p>}
      {f.crop_history.length > 0 && <p className="mt-2 truncate text-xs text-ink-muted">History: {f.crop_history.slice(0, 3).map((c) => `${c.crop} ${c.year}`).join(', ')}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Link to={`/map?field=${f.id}`} className={buttonVariants({ variant: 'secondary', size: 'sm' })}><MapIcon className="h-3.5 w-3.5" aria-hidden />{f.has_geometry ? 'View on map' : 'View / draw on map'}</Link>
        {isManager && <Button size="sm" variant="ghost" onClick={() => onEdit(f)}>Edit</Button>}
      </div>
    </li>
  )
}

export default function FarmerDetailPage() {
  const { id } = useParams()
  const { isManager } = useAuth()
  const [tab, setTab] = useState('overview')
  const [fieldForm, setFieldForm] = useState({ open: false, field: null })
  const [bookingOpen, setBookingOpen] = useState(false)
  const [messageFor, setMessageFor] = useState(null)
  const { data: p, loading, error, reload } = useAsync(() => getFarmerProfile(id), [id], { enabled: isManager })
  const { data: landUnits } = useAsync(listLandUnits)
  const { data: services } = useAsync(listServices)

  if (!isManager) return <Panel><EmptyState title="Managers only" description="Farmer profiles include payment details and are limited to managers." /></Panel>
  if (loading && !p) return <div className="space-y-4"><Skeleton className="h-40" /><Skeleton className="h-64" /></div>
  if (error) return <ErrorState message={error} onRetry={reload} />
  const { farmer, fields, bookings, payments, dues, groups, timeline, totals } = p
  const lastBooking = bookings[0]

  return (
    <>
      <Link to="/farmers" className="mb-3 inline-flex h-10 items-center gap-1.5 text-sm font-semibold text-ink-muted transition-colors hover:text-ink"><ArrowLeft className="h-4 w-4" aria-hidden />All farmers</Link>

      <section className="relative overflow-hidden rounded-md border border-stone-200 bg-gradient-to-br from-forest-50 via-white to-white p-5">
        <Furrow className="text-forest/10" lines={8} />
        <div className="relative flex flex-col gap-4 md:flex-row md:items-center">
          <Monogram name={farmer.name} village={farmer.village_name} size="xl" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-extrabold tracking-[-0.03em]">{farmer.name}</h1>
              {!farmer.is_active && <Badge>Inactive</Badge>}
              <DuesPill value={dues.outstanding} />
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-soft">
              <a href={`tel:${farmer.phone}`} className="num inline-flex items-center gap-1.5 hover:text-ink"><Phone className="h-3.5 w-3.5" aria-hidden />{farmer.phone}</a>
              <span className="inline-flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" aria-hidden />{farmer.village_name}</span>
              <span className="num">{formatNumber(farmer.land_area)} {farmer.land_unit_code} ({formatNumber(farmer.area_acres)} acres)</span>
            </p>
            {groups.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{groups.map((g) => <Badge key={g.id} tone="info"><Users className="h-3 w-3" aria-hidden />{g.name}{g.is_representative ? ' (rep.)' : ''}</Badge>)}</div>}
          </div>
          <div className="flex flex-wrap gap-2 md:max-w-xs md:justify-end">
            <Button icon={<CalendarPlus className="h-4 w-4" />} onClick={() => setBookingOpen(true)} disabled={!services}>New booking</Button>
            <Button variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => setFieldForm({ open: true, field: null })}>Add field</Button>
            <Button variant="secondary" icon={<MessageCircle className="h-4 w-4" />} onClick={() => lastBooking && setMessageFor(lastBooking.id)} disabled={!lastBooking} title={lastBooking ? `Draft for ${lastBooking.reference}` : 'No bookings yet'}>Copy confirmation</Button>
          </div>
        </div>
      </section>

      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiStat label="Fields" value={totals.fields} hint={`${formatNumber(totals.declared_acres)} acres declared`} />
        <KpiStat label="Bookings" value={totals.bookings} hint={`${totals.completed} completed`} />
        <KpiStat label="Total billed" value={formatINR(dues.total_invoiced)} hint={`${formatINR(dues.total_paid)} received`} />
        <KpiStat label="Outstanding" value={formatINR(dues.outstanding)} tone={dues.outstanding > 0 ? 'danger' : 'success'}
          hint={dues.unpaid_invoices ? `${dues.unpaid_invoices} unpaid invoice${dues.unpaid_invoices === 1 ? '' : 's'}${dues.oldest_unpaid_since ? `, oldest ${formatRelative(dues.oldest_unpaid_since)}` : ''}` : 'All settled'} />
      </div>

      <Tabs className="mt-6 overflow-x-auto" value={tab} onChange={setTab} tabs={[
        { value: 'overview', label: 'Overview' }, { value: 'fields', label: 'Fields', count: fields.length },
        { value: 'bookings', label: 'Bookings', count: totals.bookings }, { value: 'payments', label: 'Payments', count: payments.length }, { value: 'khata', label: 'Khata' },
      ]} />

      <div className="mt-4">
        {tab === 'overview' && (
          <div className="grid gap-4 lg:grid-cols-5">
            <Panel title="Activity" caption="Timeline" className="lg:col-span-3">
              {timeline.length === 0 ? <EmptyState title="No activity yet" description="Bookings, payments and requests will appear here." /> : (
                <ol className="relative space-y-4 border-l-2 border-stone-200 pl-5">
                  {timeline.slice(0, 20).map((t, i) => (
                    <li key={i} className="relative">
                      <span className={cn('absolute -left-[1.6rem] top-1.5 h-3 w-3 rounded-full border-2 border-white', TIMELINE_STYLE[t.type])} aria-hidden />
                      <p className="text-sm font-semibold">{t.link ? <Link className="hover:underline" to={t.link}>{t.title}</Link> : t.title}</p>
                      <p className="text-xs text-ink-muted">{t.detail}</p>
                      <p className="num text-xs text-ink-faint">{formatDateTime(t.at)}</p>
                    </li>
                  ))}
                </ol>
              )}
            </Panel>
            <Panel title="Fields" caption="Land & crops" className="lg:col-span-2" action={<button type="button" className="text-xs font-semibold text-forest-600 hover:underline" onClick={() => setTab('fields')}>View all</button>}>
              {fields.length === 0 ? <EmptyState title="No fields saved" description="Save a field once and it is reused for every booking." action={<Button size="sm" onClick={() => setFieldForm({ open: true, field: null })}>Add field</Button>} /> : (
                <ul className="divide-y divide-stone-200">{fields.slice(0, 4).map((f) => (
                  <li key={f.id} className="flex items-center justify-between gap-3 py-2.5"><span className="min-w-0 truncate text-sm font-medium">{f.name}<span className="ml-2 text-xs font-normal text-ink-muted">{f.crop || 'no crop'}</span></span>
                    <span className="num shrink-0 text-sm font-semibold">{formatNumber(f.declared_acres)} ac</span></li>))}</ul>
              )}
            </Panel>
          </div>
        )}

        {tab === 'fields' && (fields.length === 0
          ? <Panel><EmptyState icon={Sprout} title="No fields saved yet" description="Add the farmer's fields once; bookings and the map reuse them." action={<Button onClick={() => setFieldForm({ open: true, field: null })} icon={<Plus className="h-4 w-4" />}>Add field</Button>} /></Panel>
          : <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{fields.map((f) => <FieldCard key={f.id} f={f} isManager={isManager} onEdit={(x) => setFieldForm({ open: true, field: { ...x, village: farmer.village, original_unit: landUnits?.find((u) => u.code === x.original_unit)?.id, notes: '' } })} />)}</ul>)}

        {tab === 'bookings' && (
          <Panel flush>
            {bookings.length === 0 ? <EmptyState title="No bookings yet" description="Jobs booked for this farmer are listed here." /> : (
              <ul className="divide-y divide-stone-200">{bookings.map((b) => (
                <li key={b.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                  <div className="min-w-0"><p className="text-sm font-semibold"><Link to={`/bookings?booking=${b.id}`} className="num hover:underline">{b.reference}</Link> <span className="font-normal text-ink-muted">- {b.service_name}</span></p>
                    <p className="num text-xs text-ink-muted">{formatDate(b.requested_date)} - {formatNumber(b.quantity)} {b.billing_unit} at {formatINR(b.agreed_rate)}{b.field_name ? ` - ${b.field_name}` : ''}</p></div>
                  <div className="flex shrink-0 items-center gap-3"><StatusBadge kind="booking" status={b.status} /><span className="num text-sm font-semibold">{formatINR(b.estimated_amount)}</span>
                    <Button size="icon" variant="ghost" aria-label={`Confirmation message for ${b.reference}`} onClick={() => setMessageFor(b.id)}><MessageCircle className="h-4 w-4" /></Button></div>
                </li>))}</ul>
            )}
          </Panel>
        )}

        {tab === 'payments' && (
          <Panel flush>
            {payments.length === 0 ? <EmptyState title="No payments yet" description="Payments recorded against this farmer's invoices appear here." /> : (
              <ul className="divide-y divide-stone-200">{payments.map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-3 px-4 py-3"><div><p className="num text-sm font-semibold">{formatINR(x.amount)} <span className="font-normal uppercase text-ink-muted">{x.method}</span></p>
                  <p className="num text-xs text-ink-muted">{x.invoice} - {formatDateTime(x.paid_at)}{x.reference ? ` - ${x.reference}` : ''}</p></div></li>))}</ul>
            )}
          </Panel>
        )}

        {tab === 'khata' && (
          <Panel>
            {/* SLOT: the Digital Khata ledger content belongs to the finance module; this links to it. */}
            <EmptyState icon={BookOpen} title="Digital Khata" description="The running account for this farmer (credit, partial payments, reminders) lives in the Khata."
              action={<Link to={`/khata?farmer=${farmer.id}`} className={buttonVariants({ variant: 'primary' })}>Open this farmer's Khata</Link>} />
          </Panel>
        )}
      </div>

      <FieldFormDialog open={fieldForm.open} onOpenChange={(o) => setFieldForm((s) => ({ ...s, open: o }))} farmer={farmer} field={fieldForm.field} landUnits={landUnits} onSaved={() => reload({ silent: true })} />
      {services && <BookingFormDialog open={bookingOpen} onOpenChange={setBookingOpen} services={services} initialFarmerId={farmer.id} onSaved={() => reload({ silent: true })} />}
      <ConfirmationMessageDialog bookingId={messageFor} open={!!messageFor} onOpenChange={(o) => !o && setMessageFor(null)} />
    </>
  )
}
