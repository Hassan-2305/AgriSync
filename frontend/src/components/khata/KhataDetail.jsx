import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, BellRing, FileText, Wallet } from 'lucide-react'
import { Button, EmptyState, ErrorState, Skeleton } from '../ui'
import { FarmerPaymentDialog } from './FarmerPaymentDialog'
import { ReminderDialog } from './ReminderDialog'
import { StatementDialog } from './StatementDialog'
import { useAsync } from '../../hooks/useAsync'
import { getKhata } from '../../services/finance'
import { formatDate, formatDateTime, formatINR } from '../../utils/format'
import { cn } from '../../utils/cn'

const TYPE = { invoice: ['Bill', 'bg-forest text-white'], payment: ['Paid', 'bg-success-soft text-success'], credit_note: ['Credit', 'bg-harvest-100 text-ink'], tool_rental: ['Tool', 'bg-stone-200 text-ink-soft'] }
const Chip = ({ type }) => <span className={cn('inline-block w-12 rounded px-1.5 py-0.5 text-center text-[10px] font-bold uppercase tracking-wide', TYPE[type]?.[1])}>{TYPE[type]?.[0] ?? type}</span>

function Stat({ label, value, tone, hint }) {
  return <div className="min-w-0 p-4"><p className="micro-label">{label}</p><p className={cn('font-kpi num mt-1 text-2xl leading-tight', tone)}>{value}</p>{hint && <p className="mt-0.5 text-xs text-ink-muted">{hint}</p>}</div>
}

export function KhataDetail({ farmerId, onBack, onChanged }) {
  const { data, loading, error, reload } = useAsync(() => getKhata(farmerId), [farmerId])
  const [pay, setPay] = useState(false)
  const [reminder, setReminder] = useState(false)
  const [statement, setStatement] = useState(false)
  const refresh = () => { reload({ silent: true }); onChanged?.() }

  if (loading && !data) return <div className="space-y-3"><Skeleton className="h-28" /><Skeleton className="h-72" /></div>
  if (error) return <ErrorState message={error} onRetry={reload} />
  const { farmer, summary, ledger, open_invoices: openInvs, reminders } = data
  const invoiceOwed = Number(summary.invoice_outstanding)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <button type="button" onClick={onBack} className="mb-1 inline-flex items-center gap-1 text-xs font-semibold text-forest-500 lg:hidden"><ArrowLeft className="h-3.5 w-3.5" aria-hidden />All farmers</button>
          <h2 className="font-display text-2xl font-extrabold tracking-tight">{farmer.name}</h2>
          <p className="text-sm text-ink-muted">{farmer.village}{farmer.phone && <> - <span className="num">{farmer.phone}</span></>} - <Link className="font-semibold text-forest-500 underline-offset-4 hover:underline" to={`/farmers/${farmer.id}`}>Profile</Link></p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button icon={<Wallet className="h-4 w-4" />} disabled={invoiceOwed <= 0} onClick={() => setPay(true)}>Record payment</Button>
          <Button variant="secondary" icon={<BellRing className="h-4 w-4" />} disabled={Number(summary.balance) <= 0} onClick={() => setReminder(true)}>Reminder</Button>
          <Button variant="secondary" icon={<FileText className="h-4 w-4" />} onClick={() => setStatement(true)}>Statement</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 divide-stone-200 overflow-hidden rounded-lg border border-stone-200 bg-white sm:grid-cols-4 sm:divide-x [&>*:nth-child(-n+2)]:border-b sm:[&>*:nth-child(-n+2)]:border-b-0">
        <Stat label="Balance owed" value={formatINR(summary.balance)} tone={Number(summary.balance) > 0 ? 'text-danger' : 'text-success'} />
        <Stat label="Overdue" value={formatINR(summary.overdue_amount)} tone={Number(summary.overdue_amount) > 0 ? 'text-danger' : undefined} hint={summary.overdue_invoices ? `${summary.overdue_invoices} invoice(s)` : 'Nothing overdue'} />
        <Stat label="Next due" value={summary.next_due_date ? formatDate(summary.next_due_date) : '-'} hint={summary.deferred_until_harvest ? `After harvest${summary.expected_payment_date ? ` (${formatDate(summary.expected_payment_date)})` : ''}` : `${summary.open_invoices} open invoice(s)`} />
        <Stat label="Last reminder" value={summary.last_reminder_at ? formatDate(summary.last_reminder_at) : 'None'} hint="Logged when staff send one" />
      </div>
      {Number(summary.tool_rental_balance) !== 0 && <p className="text-xs text-ink-muted">Includes {formatINR(summary.tool_rental_balance)} from tool rentals.</p>}

      <section className="overflow-hidden rounded-lg border border-stone-200 bg-white">
        <h3 className="micro-label border-b border-stone-200 bg-stone-50 px-4 py-2.5">Ledger - bills, payments and corrections</h3>
        {ledger.entries.length === 0 ? <EmptyState title="No entries yet" description="Bills appear here when this farmer's jobs are completed." /> : (
          <>
            <div className="hidden md:block">
              <table className="w-full table-fixed text-sm">
                <colgroup><col className="w-28" /><col /><col className="w-28" /><col className="w-28" /><col className="w-32" /></colgroup>
                <thead className="border-b border-stone-200 text-left"><tr><th className="micro-label px-4 py-2">Date</th><th className="micro-label px-2 py-2">Entry</th><th className="micro-label px-2 py-2 text-right">Debit</th><th className="micro-label px-2 py-2 text-right">Credit</th><th className="micro-label px-4 py-2 text-right">Balance</th></tr></thead>
                <tbody className="divide-y divide-stone-200/80">
                  {ledger.entries.map((e, i) => (
                    <tr key={i} className={cn(e.overdue && 'bg-danger-soft/40')}>
                      <td className="num whitespace-nowrap px-4 py-2.5 text-xs text-ink-muted">{formatDate(e.date)}</td>
                      <td className="px-2 py-2.5"><div className="flex items-start gap-2"><Chip type={e.type} /><div className="min-w-0"><p className="truncate font-semibold">{e.description}</p>
                        <p className="num text-xs text-ink-muted">{e.ref}{e.type === 'invoice' && e.outstanding > 0 && (e.deferred_until_harvest ? ` - after harvest (${e.expected_payment_date ? formatDate(e.expected_payment_date) : 'date not set'})` : e.due_date ? ` - due ${formatDate(e.due_date)}` : '')}{e.overdue && <b className="ml-1 text-danger">OVERDUE</b>}</p></div></div></td>
                      <td className="num px-2 py-2.5 text-right">{Number(e.debit) ? formatINR(e.debit) : ''}</td>
                      <td className="num px-2 py-2.5 text-right text-success">{Number(e.credit) ? formatINR(e.credit) : ''}</td>
                      <td className={cn('num px-4 py-2.5 text-right font-bold', e.balance > 0 ? 'text-ink' : 'text-success')}>{formatINR(e.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-stone-200 md:hidden">
              {ledger.entries.map((e, i) => (
                <li key={i} className={cn('p-3', e.overdue && 'bg-danger-soft/40')}>
                  <div className="flex items-start justify-between gap-2"><div className="flex min-w-0 items-start gap-2"><Chip type={e.type} /><div className="min-w-0"><p className="text-sm font-semibold">{e.description}</p><p className="num text-xs text-ink-muted">{formatDate(e.date)} - {e.ref}{e.overdue && <b className="ml-1 text-danger">OVERDUE</b>}</p></div></div>
                    <p className={cn('num shrink-0 text-sm font-bold', Number(e.credit) ? 'text-success' : 'text-ink')}>{Number(e.credit) ? `- ${formatINR(e.credit)}` : formatINR(e.debit)}</p></div>
                  <p className="num mt-1 text-right text-xs text-ink-muted">Balance {formatINR(e.balance)}</p>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <p className="text-xs text-ink-muted">UPI payments are recorded from the reference staff enter; KrishiFlow does not process or verify UPI. {openInvs.length > 0 && <>Open bills: {openInvs.map((i) => i.reference).join(', ')}.</>}</p>

      {reminders.length > 0 && (
        <section className="overflow-hidden rounded-lg border border-stone-200 bg-white">
          <h3 className="micro-label border-b border-stone-200 bg-stone-50 px-4 py-2.5">Reminder log (sent manually by staff)</h3>
          <ul className="divide-y divide-stone-200">{reminders.map((r) => <li key={r.id} className="px-4 py-2.5 text-sm"><span className="num font-semibold">{formatDateTime(r.created_at)}</span> - {r.language === 'hi' ? 'Hindi' : 'English'} - {formatINR(r.amount_outstanding)} outstanding{r.created_by_name && <span className="text-ink-muted"> - by {r.created_by_name}</span>}</li>)}</ul>
        </section>
      )}

      <FarmerPaymentDialog open={pay} onOpenChange={setPay} farmer={farmer} owed={invoiceOwed} onSaved={refresh} />
      <ReminderDialog open={reminder} onOpenChange={setReminder} farmer={farmer} onLogged={refresh} />
      <StatementDialog open={statement} onOpenChange={setStatement} farmer={farmer} />
    </div>
  )
}
