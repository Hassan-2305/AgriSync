import { Link } from 'react-router-dom'
import { Banknote, ExternalLink, Smartphone, Wallet } from 'lucide-react'
import { Button, Drawer, EmptyState, ErrorState, Skeleton, StatusBadge } from '../ui'
import { useAsync } from '../../hooks/useAsync'
import { getInvoice } from '../../services/invoices'
import { PAYMENT_METHODS } from '../../utils/constants'
import { formatDate, formatDateTime, formatINR, formatNumber } from '../../utils/format'
import { cn } from '../../utils/cn'

function Line({ label, value, strong, className }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-3 py-1.5 text-sm', strong && 'mt-1 border-t-2 border-ink/80 pt-3 text-base font-extrabold', className)}>
      <dt className={strong ? 'font-display' : 'text-ink-muted'}>{label}</dt><dd className={cn('num', strong && 'font-kpi text-xl')}>{value}</dd>
    </div>
  )
}

/** Invoice slide-over laid out like a real invoice: letterhead, billed-to, line item, totals, payment ledger. */
export function InvoiceDrawer({ invoiceId, refreshKey, onClose, onRecordPayment }) {
  const { data, loading, error, reload } = useAsync(() => getInvoice(invoiceId), [invoiceId, refreshKey], { enabled: !!invoiceId })
  const inv = data?.id === invoiceId ? data : null

  return (
    <Drawer open={!!invoiceId} onOpenChange={(o) => !o && onClose()} title={inv?.reference ?? 'Invoice'} description="Invoice detail">
      {loading && !inv ? <div className="space-y-3 p-5"><Skeleton className="h-16" /><Skeleton className="h-40" /></div>
        : error ? <ErrorState message={error} onRetry={reload} />
        : inv && (
          <div className="p-3 sm:p-5">
            <article className="relative overflow-hidden rounded-lg border border-stone-300 bg-white shadow-[0_10px_30px_-16px_rgba(23,61,45,0.4)]">
              <header className="flex items-start justify-between gap-3 bg-forest px-5 py-4 text-white">
                <div className="min-w-0">
                  <p className="font-display text-base font-extrabold tracking-tight">Dharti Agri Rentals</p>
                  <p className="text-xs text-forest-200">Indore, Madhya Pradesh</p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-harvest-200">Invoice</p>
                  <p className="num font-mono text-sm font-bold">{inv.reference}</p>
                </div>
              </header>
              <div className="h-1 bg-gradient-to-r from-harvest via-harvest-300 to-leaf" aria-hidden />

              <section className="grid grid-cols-2 gap-x-4 gap-y-4 p-5 text-sm">
                <div className="col-span-2 flex items-start justify-between gap-3 sm:col-span-1 sm:block">
                  <div className="min-w-0"><p className="micro-label">Billed to</p>
                    <p className="mt-0.5 truncate font-display text-lg font-bold">{inv.farmer_name}</p>
                    <p className="text-sm text-ink-muted">{inv.village_name}</p></div>
                  <div className="sm:mt-2"><StatusBadge kind="invoice" status={inv.status} /></div>
                </div>
                <dl className="col-span-2 grid grid-cols-2 gap-4 sm:col-span-1">
                  <div><dt className="micro-label">Invoice date</dt><dd className="num mt-0.5">{formatDate(inv.created_at)}</dd></div>
                  <div><dt className="micro-label">Booking</dt><dd className="mt-0.5"><Link to={`/bookings?search=${inv.booking_reference}`} className="num inline-flex items-center gap-1 font-semibold text-forest-500 underline-offset-4 hover:underline">{inv.booking_reference}<ExternalLink className="h-3 w-3" aria-hidden /></Link></dd></div>
                </dl>
              </section>

              <section className="px-5 pb-5">
                <div className="micro-label flex justify-between border-b border-stone-300 pb-2"><span>Description</span><span>Amount</span></div>
                <div className="flex items-start justify-between gap-3 border-b border-dashed border-stone-300 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{inv.service_name}</p>
                    <p className="num text-xs text-ink-muted">{formatNumber(inv.quantity)} {inv.billing_unit} x {formatINR(inv.rate)}</p>
                  </div>
                  <p className="num shrink-0 text-sm font-semibold">{formatINR(inv.total_amount)}</p>
                </div>
                <dl className="mt-2 sm:ml-auto sm:max-w-xs">
                  <Line label="Total" value={formatINR(inv.total_amount)} />
                  <Line label="Paid" value={formatINR(inv.amount_paid)} className="text-success" />
                  <Line label="Balance due" value={formatINR(inv.outstanding)} strong className={inv.outstanding > 0 ? 'text-danger' : 'text-success'} />
                </dl>
                <p className="mt-3 text-[11px] text-ink-muted">No GST on agricultural machine hire.</p>
                {inv.outstanding > 0 && <Button className="mt-4 w-full sm:w-auto" icon={<Wallet className="h-4 w-4" />} onClick={() => onRecordPayment(inv)}>Record payment</Button>}
              </section>

              {inv.status === 'paid' && <span className="pointer-events-none absolute right-6 top-28 rotate-[-12deg] rounded-md border-4 border-double border-success/50 px-3 py-1 font-display text-2xl font-extrabold uppercase tracking-widest text-success/50" aria-hidden>Paid</span>}
            </article>

            <section className="mt-4 overflow-hidden rounded-lg border border-stone-200 bg-white">
              <h3 className="micro-label border-b border-stone-200 bg-stone-50 px-5 py-2.5">Payment ledger ({inv.payments.length})</h3>
              {inv.payments.length === 0 ? <EmptyState title="No payments yet" description="Payments recorded against this invoice will appear here." /> : (
                <ul className="divide-y divide-stone-200">
                  {inv.payments.map((p) => (
                    <li key={p.id} className="flex items-center gap-3 px-5 py-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">{p.method === 'upi' ? <Smartphone className="h-4 w-4" aria-hidden /> : <Banknote className="h-4 w-4" aria-hidden />}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">{PAYMENT_METHODS[p.method] ?? p.method}</p>
                        <p className="num truncate text-xs text-ink-muted">{formatDateTime(p.paid_at)}{p.reference && ` - ${p.reference}`}</p>
                      </div>
                      <p className="num shrink-0 text-sm font-bold text-success">+ {formatINR(p.amount)}</p>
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
