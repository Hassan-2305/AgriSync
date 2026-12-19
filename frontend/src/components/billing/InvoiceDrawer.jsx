import { Link } from 'react-router-dom'
import { useState } from 'react'
import { Banknote, BookOpen, CalendarClock, ExternalLink, FilePenLine, Printer, Smartphone, Wallet } from 'lucide-react'
import { Button, Drawer, EmptyState, ErrorState, Skeleton, StatusBadge } from '../ui'
import { useAsync } from '../../hooks/useAsync'
import { getInvoice } from '../../services/invoices'
import { AdjustmentDialog } from './AdjustmentDialog'
import { TermsDialog } from './TermsDialog'
import { invoiceHtml, printHtml } from './printDocs'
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
export function InvoiceDrawer({ invoiceId, refreshKey, onClose, onRecordPayment, onChanged }) {
  const { data, loading, error, reload } = useAsync(() => getInvoice(invoiceId), [invoiceId, refreshKey], { enabled: !!invoiceId })
  const inv = data?.id === invoiceId ? data : null
  const [adjusting, setAdjusting] = useState(false)
  const [terms, setTerms] = useState(false)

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
                {inv.work && (inv.work.hours_on_job || inv.work.meter_start != null || inv.work.execution) && (
                  <p className="num border-b border-dashed border-stone-300 py-2 text-xs text-ink-muted">
                    Recorded basis: {inv.work.hours_on_job ? `${formatNumber(inv.work.hours_on_job)} h on job` : ''}
                    {inv.work.meter_start != null && inv.work.meter_end != null ? ` - hour meter ${inv.work.meter_start} to ${inv.work.meter_end}` : ''}
                    {inv.work.execution ? ` - field record: ${Object.entries(inv.work.execution).map(([k, v]) => `${k.replace(/_/g, ' ')} ${v}`).join(', ')}` : ''}
                  </p>
                )}
                {inv.lines.map((l) => (
                  <div key={l.id} className="flex items-start justify-between gap-3 border-b border-dashed border-stone-300 py-2.5">
                    <div className="min-w-0"><p className="text-sm font-semibold">{l.description} <span className="text-xs font-normal text-ink-muted">({l.kind === 'discount' ? 'discount' : 'extra charge'})</span></p>
                      <p className="text-xs text-ink-muted">{l.reason} - authorised by {l.authorised_by_name}</p></div>
                    <p className={cn('num shrink-0 text-sm font-semibold', l.kind === 'discount' && 'text-success')}>{l.kind === 'discount' ? '-' : ''}{formatINR(l.amount)}</p>
                  </div>
                ))}
                <dl className="mt-2 sm:ml-auto sm:max-w-xs">
                  {(Number(inv.extra_charges) > 0 || Number(inv.discount_amount) > 0 || Number(inv.tax_amount) > 0 || Number(inv.credited_amount) > 0) && <>
                    <Line label="Job amount" value={formatINR(inv.base_amount)} />
                    {Number(inv.extra_charges) > 0 && <Line label="Extra charges" value={formatINR(inv.extra_charges)} />}
                    {Number(inv.discount_amount) > 0 && <Line label="Discounts" value={`-${formatINR(inv.discount_amount)}`} />}
                    {Number(inv.tax_amount) > 0 && <Line label={`Tax (${formatNumber(inv.tax_rate)}%)`} value={formatINR(inv.tax_amount)} />}
                    {Number(inv.credited_amount) > 0 && <Line label="Credit notes" value={`-${formatINR(inv.credited_amount)}`} />}
                  </>}
                  <Line label="Total" value={formatINR(inv.total_amount)} />
                  <Line label="Paid" value={formatINR(inv.amount_paid)} className="text-success" />
                  <Line label="Balance due" value={formatINR(inv.outstanding)} strong className={inv.outstanding > 0 ? 'text-danger' : 'text-success'} />
                </dl>
                <p className="mt-3 text-[11px] text-ink-muted">{inv.tax_note || 'Agricultural machine hire for farming - no GST applied (default configuration).'}</p>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded border border-stone-200 bg-stone-50 px-3 py-2 text-xs">
                  <span className="flex items-center gap-1.5"><CalendarClock className="h-3.5 w-3.5 text-ink-muted" aria-hidden />
                    {inv.deferred_until_harvest ? <>Pays after harvest - promised <b className="num">{inv.expected_payment_date ? formatDate(inv.expected_payment_date) : 'date not set'}</b></> : <>Due <b className="num">{inv.due_date ? formatDate(inv.due_date) : 'not set'}</b></>}
                    {inv.overdue && <span className="rounded bg-danger-soft px-1.5 py-0.5 font-bold text-danger">Overdue</span>}
                  </span>
                  <button type="button" className="font-semibold text-forest-500 underline-offset-4 hover:underline" onClick={() => setTerms(true)}>Change terms</button>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {inv.outstanding > 0 && <Button className="flex-1 sm:flex-none" icon={<Wallet className="h-4 w-4" />} onClick={() => onRecordPayment(inv)}>Record payment</Button>}
                  {inv.outstanding > 0 && <Button variant="secondary" icon={<FilePenLine className="h-4 w-4" />} onClick={() => setAdjusting(true)}>Adjust</Button>}
                  <Button variant="secondary" icon={<Printer className="h-4 w-4" />} onClick={() => printHtml(invoiceHtml(inv))}>Print / PDF</Button>
                  <Link to={`/khata?farmer=${inv.farmer}`} className="inline-flex h-10 items-center gap-1.5 px-2 text-sm font-semibold text-forest-500 underline-offset-4 hover:underline"><BookOpen className="h-4 w-4" aria-hidden />Khata</Link>
                </div>
              </section>

              {inv.status === 'paid' && <span className="pointer-events-none absolute right-6 top-28 rotate-[-12deg] rounded-md border-4 border-double border-success/50 px-3 py-1 font-display text-2xl font-extrabold uppercase tracking-widest text-success/50" aria-hidden>Paid</span>}
            </article>

            {inv.credit_notes.length > 0 && (
              <section className="mt-4 overflow-hidden rounded-lg border border-stone-200 bg-white">
                <h3 className="micro-label border-b border-stone-200 bg-stone-50 px-5 py-2.5">Credit notes ({inv.credit_notes.length})</h3>
                <ul className="divide-y divide-stone-200">{inv.credit_notes.map((c) => (
                  <li key={c.id} className="flex items-start justify-between gap-3 px-5 py-3"><div className="min-w-0"><p className="num text-sm font-bold">{c.reference}</p><p className="text-xs text-ink-muted">{c.reason} - {c.authorised_by_name}, {formatDate(c.created_at)}</p></div><p className="num text-sm font-bold text-success">- {formatINR(c.amount)}</p></li>
                ))}</ul>
              </section>
            )}

            <section className="mt-4 overflow-hidden rounded-lg border border-stone-200 bg-white">
              <h3 className="micro-label border-b border-stone-200 bg-stone-50 px-5 py-2.5">Payment ledger ({inv.payments.length})</h3>
              {inv.payments.length === 0 ? <EmptyState title="No payments yet" description="Payments recorded against this invoice will appear here." /> : (
                <ul className="divide-y divide-stone-200">
                  {inv.payments.map((p) => (
                    <li key={p.id} className="flex items-center gap-3 px-5 py-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">{p.method === 'upi' ? <Smartphone className="h-4 w-4" aria-hidden /> : <Banknote className="h-4 w-4" aria-hidden />}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">{p.method === 'upi' ? 'UPI (recorded by staff)' : (PAYMENT_METHODS[p.method] ?? p.method)}</p>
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
      <AdjustmentDialog open={adjusting} onOpenChange={setAdjusting} invoice={inv} onSaved={() => { reload({ silent: true }); onChanged?.() }} />
      <TermsDialog open={terms} onOpenChange={setTerms} invoice={inv} onSaved={() => { reload({ silent: true }); onChanged?.() }} />
    </Drawer>
  )
}
