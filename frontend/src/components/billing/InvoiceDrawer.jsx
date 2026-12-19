import { Link } from 'react-router-dom'
import { ExternalLink, Wallet } from 'lucide-react'
import { Button, Drawer, EmptyState, ErrorState, Skeleton, StatusBadge } from '../ui'
import { useAsync } from '../../hooks/useAsync'
import { getInvoice } from '../../services/invoices'
import { PAYMENT_METHODS } from '../../utils/constants'
import { formatDate, formatDateTime, formatINR, formatNumber } from '../../utils/format'
import { cn } from '../../utils/cn'

function Line({ label, value, strong, className }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-3 py-1.5 text-sm', strong && 'border-t border-stone-300 pt-3 font-bold', className)}>
      <dt className={strong ? '' : 'text-ink-muted'}>{label}</dt><dd className="num">{value}</dd>
    </div>
  )
}

/** Invoice detail slide-over: header, farmer, line item, totals and payment history. */
export function InvoiceDrawer({ invoiceId, refreshKey, onClose, onRecordPayment }) {
  const { data, loading, error, reload } = useAsync(() => getInvoice(invoiceId), [invoiceId, refreshKey], { enabled: !!invoiceId })
  const inv = data?.id === invoiceId ? data : null

  return (
    <Drawer open={!!invoiceId} onOpenChange={(o) => !o && onClose()} title={inv?.reference ?? 'Invoice'} description="Invoice detail">
      {loading && !inv ? <div className="space-y-3 p-5"><Skeleton className="h-16" /><Skeleton className="h-40" /></div>
        : error ? <ErrorState message={error} onRetry={reload} />
        : inv && (
          <div className="space-y-px">
            <section className="space-y-4 border-b border-stone-200 bg-white p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="micro-label">Billed to</p>
                  <p className="mt-0.5 truncate font-display text-lg font-bold">{inv.farmer_name}</p>
                  <p className="text-sm text-ink-muted">{inv.village_name}</p>
                </div>
                <StatusBadge kind="invoice" status={inv.status} />
              </div>
              <dl className="grid grid-cols-2 gap-4 text-sm">
                <div><dt className="micro-label">Invoice date</dt><dd className="num mt-0.5">{formatDate(inv.created_at)}</dd></div>
                <div><dt className="micro-label">Booking</dt><dd className="mt-0.5"><Link to={`/bookings?search=${inv.booking_reference}`} className="num inline-flex items-center gap-1 font-semibold text-forest-500 underline-offset-4 hover:underline">{inv.booking_reference}<ExternalLink className="h-3 w-3" aria-hidden /></Link></dd></div>
              </dl>
              {inv.outstanding > 0 && <Button icon={<Wallet className="h-4 w-4" />} onClick={() => onRecordPayment(inv)}>Record payment</Button>}
            </section>

            <section className="border-b border-stone-200 bg-white p-5">
              <h3 className="micro-label mb-2">Charges</h3>
              <div className="flex items-start justify-between gap-3 border-b border-stone-200 pb-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{inv.service_name}</p>
                  <p className="num text-xs text-ink-muted">{formatNumber(inv.quantity)} {inv.billing_unit} x {formatINR(inv.rate)}</p>
                </div>
                <p className="num shrink-0 text-sm font-semibold">{formatINR(inv.total_amount)}</p>
              </div>
              <dl className="mt-2">
                <Line label="Total" value={formatINR(inv.total_amount)} />
                <Line label="Paid" value={formatINR(inv.amount_paid)} className="text-success" />
                <Line label="Outstanding" value={formatINR(inv.outstanding)} strong className={inv.outstanding > 0 ? 'text-danger' : undefined} />
              </dl>
              <p className="mt-3 rounded bg-stone-100 px-3 py-2 text-xs text-ink-muted">No GST on agricultural machine hire.</p>
            </section>

            <section className="bg-white">
              <h3 className="micro-label px-5 pt-5">Payment history ({inv.payments.length})</h3>
              {inv.payments.length === 0 ? <EmptyState title="No payments yet" description="Payments recorded against this invoice will appear here." /> : (
                <ul className="mt-2 divide-y divide-stone-200">
                  {inv.payments.map((p) => (
                    <li key={p.id} className="flex items-start justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">{PAYMENT_METHODS[p.method] ?? p.method}</p>
                        <p className="num truncate text-xs text-ink-muted">{formatDateTime(p.paid_at)}{p.reference && ` - ${p.reference}`}</p>
                      </div>
                      <p className="num shrink-0 text-sm font-semibold text-success">{formatINR(p.amount)}</p>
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
