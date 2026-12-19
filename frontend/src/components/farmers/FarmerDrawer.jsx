import { useState } from 'react'
import { Pencil, MapPin, Phone, Sprout } from 'lucide-react'
import { Badge, Button, Drawer, EmptyState, ErrorState, Skeleton, StatusBadge, Tabs } from '../ui'
import { FarmerIdentity } from './FarmerIdentity'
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

function BookingRows({ farmerId, refreshKey }) {
  const { data, loading, error, reload } = useAsync(() => listBookings({ farmer: farmerId, page_size: 100, ordering: '-created_at' }), [farmerId, refreshKey])
  if (loading) return <Skeleton className="m-4 h-24" />
  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!data.results.length) return <EmptyState title="No bookings yet" description="Jobs booked for this farmer will be listed here." />
  return (
    <ul className="divide-y divide-stone-200">
      {data.results.map((b) => (
        <li key={b.id} className="flex items-start justify-between gap-3 px-5 py-3">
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
        <li key={i.id} className="flex items-start justify-between gap-3 px-5 py-3">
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
            <div className="space-y-5 border-b border-stone-200 bg-white p-5">
              <div className="flex items-start justify-between gap-3">
                <FarmerIdentity farmer={farmer} size="lg" />
                {!farmer.is_active && <Badge tone="neutral">Inactive</Badge>}
              </div>
              <div className={cn('rounded border px-4 py-3', farmer.outstanding > 0 ? 'border-warning-border bg-warning-soft' : 'border-stone-200 bg-stone-50')}>
                <p className="micro-label">Outstanding dues</p>
                <p className={cn('font-kpi mt-1 text-3xl', farmer.outstanding > 0 ? 'text-danger' : 'text-ink')}>{formatINR(farmer.outstanding)}</p>
              </div>
              <dl className="grid gap-4 sm:grid-cols-2">
                <Detail icon={MapPin} label="Village">{farmer.village_name}{farmer.address && <span className="block text-xs text-ink-muted">{farmer.address}</span>}</Detail>
                <Detail icon={Sprout} label="Land"><span className="num">{formatNumber(farmer.land_area)} {farmer.land_unit_code}</span>{farmer.land_unit_code !== 'acre' && <span className="num block text-xs text-ink-muted">= {formatNumber(farmer.area_acres)} acres</span>}</Detail>
                <Detail icon={Phone} label="Phone"><span className="num">{farmer.phone}</span></Detail>
              </dl>
              {farmer.notes && <p className="rounded bg-stone-100 px-3 py-2 text-sm text-ink-soft">{farmer.notes}</p>}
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
