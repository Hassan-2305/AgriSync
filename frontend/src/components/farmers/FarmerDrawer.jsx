import { useState } from 'react'
import { Pencil, MapPin, Phone, Sprout } from 'lucide-react'
import { Button, Drawer, EmptyState, ErrorState, Furrow, Skeleton, StatusBadge, Tabs } from '../ui'
import { Monogram } from './FarmerIdentity'
import { useAsync } from '../../hooks/useAsync'
import { useAuth } from '../../services/auth'
import { getFarmer } from '../../services/farmers'
import { listBookings } from '../../services/bookings'
import { listInvoices } from '../../services/invoices'
import { formatDate, formatINR, formatNumber } from '../../utils/format'
import { cn } from '../../utils/cn'

function Detail({ icon: Icon, label, children }) {
  return (
    <div className="flex gap-3">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-ink-faint" aria-hidden />
      <div className="min-w-0"><dt className="micro-label">{label}</dt><dd className="mt-0.5 text-sm">{children}</dd></div>
    </div>
  )
}

function MiniStat({ label, value, unit, tone }) {
  return (
    <div className="min-w-0 rounded-md border border-stone-200 bg-white px-3 py-2.5 shadow-sm">
      <p className="micro-label">{label}</p>
      <p className={cn('font-kpi mt-0.5 truncate text-lg leading-tight', tone === 'danger' ? 'text-danger' : 'text-ink')}>{value}{unit && <span className="ml-1 font-sans text-xs font-medium text-ink-muted">{unit}</span>}</p>
    </div>
  )
}

function BookingRows({ farmerId, refreshKey }) {
  const { data, loading, error, reload } = useAsync(() => listBookings({ farmer: farmerId, page_size: 100, ordering: '-created_at' }), [farmerId, refreshKey])
  if (loading) return <Skeleton className="m-4 h-24" />
  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!data.results.length) return <EmptyState title="No bookings yet" description="Jobs booked for this farmer will be listed here." />
  return (
    <ul className="divide-y divide-stone-200">
      {data.results.map((b) => (
        <li key={b.id} className="flex items-start justify-between gap-3 px-5 py-3 transition-colors hover:bg-stone-50">
          <div className="min-w-0">
            <p className="text-sm font-semibold"><span className="num">{b.reference}</span> <span className="font-normal text-ink-muted">- {b.service_name}</span></p>
            <p className="num text-xs text-ink-muted">{formatDate(b.requested_date)} - {formatNumber(b.quantity)} {b.billing_unit}</p>
          </div>
          <div className="shrink-0 text-right">
            <StatusBadge kind="booking" status={b.status} />
            <p className="num mt-1 text-sm font-semibold">{formatINR(b.estimated_amount)}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}

function InvoiceRows({ farmerId, refreshKey }) {
  const { data, loading, error, reload } = useAsync(() => listInvoices({ farmer: farmerId, page_size: 100 }), [farmerId, refreshKey])
  if (loading) return <Skeleton className="m-4 h-24" />
  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!data.results.length) return <EmptyState title="No invoices yet" description="An invoice is created when a job is completed." />
  return (
    <ul className="divide-y divide-stone-200">
      {data.results.map((i) => (
        <li key={i.id} className="flex items-start justify-between gap-3 px-5 py-3 transition-colors hover:bg-stone-50">
          <div className="min-w-0">
            <p className="num text-sm font-semibold">{i.reference}</p>
            <p className="truncate text-xs text-ink-muted">{i.service_name} - {formatDate(i.created_at)}</p>
          </div>
          <div className="shrink-0 text-right">
            <StatusBadge kind="invoice" status={i.status} />
            <p className="num mt-1 text-xs text-ink-muted">{formatINR(i.amount_paid)} of <b className="text-ink">{formatINR(i.total_amount)}</b></p>
          </div>
        </li>
      ))}
    </ul>
  )
}

/** Right slide-over with the farmer profile. Open by passing farmerId (null = closed). */
export function FarmerDrawer({ farmerId, onClose, onEdit, refreshKey = 0 }) {
  const { isManager } = useAuth()
  const [tab, setTab] = useState('bookings')
  const { data, loading, error, reload } = useAsync(() => getFarmer(farmerId), [farmerId, refreshKey], { enabled: !!farmerId })
  const farmer = data?.id === farmerId ? data : null // ignore the previous farmer while the next one loads
  const tabs = [{ value: 'bookings', label: 'Bookings', count: farmer?.booking_count }, ...(isManager ? [{ value: 'invoices', label: 'Invoices' }] : [])]

  return (
    <Drawer
      open={!!farmerId} onOpenChange={(o) => !o && onClose()} title={farmer?.name ?? 'Farmer'} description="Farmer profile"
      actions={isManager && farmer && <Button variant="secondary" size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => onEdit(farmer)}>Edit</Button>}
    >
      {loading && !farmer ? <div className="space-y-3 p-5"><Skeleton className="h-14" /><Skeleton className="h-32" /></div>
        : error ? <ErrorState message={error} onRetry={reload} />
        : farmer && (
          <>
            <div className="border-b border-stone-200 bg-white">
              <div className="relative overflow-hidden bg-forest px-5 pb-12 pt-5 text-white">
                <Furrow className="text-leaf/30" lines={10} />
                <div className="relative flex items-center gap-4">
                  <Monogram name={farmer.name} village={farmer.village_name} size="xl" className="ring-2 ring-white/30" />
                  <div className="min-w-0">
                    <p className="truncate font-display text-xl font-extrabold leading-tight text-white">{farmer.name}</p>
                    <p className="num mt-1 flex items-center gap-1.5 text-sm text-forest-100"><Phone className="h-3.5 w-3.5" aria-hidden />{farmer.phone}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold text-white ring-1 ring-inset ring-white/25"><MapPin className="h-3 w-3" aria-hidden />{farmer.village_name}</span>
                      {!farmer.is_active && <span className="rounded-full bg-harvest-100 px-2.5 py-0.5 text-xs font-semibold text-harvest-700">Inactive</span>}
                    </div>
                  </div>
                </div>
              </div>
              <div className="relative -mt-8 grid grid-cols-3 gap-2 px-4">
                <MiniStat label="Land" value={`${formatNumber(farmer.area_acres)}`} unit="acres" />
                <MiniStat label="Bookings" value={formatNumber(farmer.booking_count)} unit="jobs" />
                <MiniStat label="Dues" value={formatINR(farmer.outstanding)} tone={farmer.outstanding > 0 ? 'danger' : undefined} />
              </div>
              <div className="space-y-4 p-5">
                <dl className="grid gap-4 sm:grid-cols-2">
                  <Detail icon={MapPin} label="Address">{farmer.address || <span className="text-ink-muted">Not recorded</span>}</Detail>
                  <Detail icon={Sprout} label="Land holding"><span className="num">{formatNumber(farmer.land_area)} {farmer.land_unit_code}</span>{farmer.land_unit_code !== 'acre' && <span className="num block text-xs text-ink-muted">= {formatNumber(farmer.area_acres)} acres</span>}</Detail>
                </dl>
                {farmer.notes && <p className="rounded-md border-l-2 border-harvest bg-harvest-50 px-3 py-2 text-sm text-ink-soft">{farmer.notes}</p>}
              </div>
            </div>
            <Tabs className="bg-white px-3" tabs={tabs} value={tab} onChange={setTab} />
            <div className="bg-white">
              {tab === 'bookings' ? <BookingRows farmerId={farmerId} refreshKey={refreshKey} /> : <InvoiceRows farmerId={farmerId} refreshKey={refreshKey} />}
            </div>
          </>
        )}
    </Drawer>
  )
}
