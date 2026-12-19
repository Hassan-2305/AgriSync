import { useState } from 'react'
import { Printer } from 'lucide-react'
import { Button, Dialog, ErrorState, Field, Input, Skeleton } from '../ui'
import { useAsync } from '../../hooks/useAsync'
import { getStatement } from '../../services/finance'
import { printHtml, statementHtml } from '../billing/printDocs'
import { formatDate, formatINR, formatNumber } from '../../utils/format'

/** Consolidated statement for a date range: every job with acres/hours, then the ledger. Print = browser print / Save as PDF. */
export function StatementDialog({ open, onOpenChange, farmer }) {
  const [range, setRange] = useState({ date_from: '', date_to: '' })
  const params = { date_from: range.date_from || undefined, date_to: range.date_to || undefined }
  const { data, loading, error, reload } = useAsync(() => getStatement(farmer.id, params), [farmer?.id, JSON.stringify(params), open], { enabled: open && !!farmer })
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="xl" title="Statement of account" description={farmer?.name}
      footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Close</Button><Button icon={<Printer className="h-4 w-4" />} disabled={!data} onClick={() => printHtml(statementHtml(data))}>Print / Save as PDF</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="From"><Input type="date" value={range.date_from} onChange={(e) => setRange((r) => ({ ...r, date_from: e.target.value }))} /></Field>
        <Field label="To"><Input type="date" value={range.date_to} onChange={(e) => setRange((r) => ({ ...r, date_to: e.target.value }))} /></Field>
      </div>
      {loading && !data ? <Skeleton className="mt-4 h-48" /> : error ? <ErrorState message={error} onRetry={reload} /> : data && (
        <div className="mt-4 space-y-4">
          <div className="flex items-baseline justify-between rounded border border-stone-200 bg-stone-50 px-4 py-3">
            <span className="micro-label">Closing balance</span><span className={`font-kpi num text-2xl ${data.ledger.closing_balance > 0 ? 'text-danger' : 'text-success'}`}>{formatINR(data.ledger.closing_balance)}</span>
          </div>
          <ul className="divide-y divide-stone-200 rounded border border-stone-200">
            {data.jobs.length === 0 && <li className="p-4 text-sm text-ink-muted">No jobs billed in this period.</li>}
            {data.jobs.map((j) => (
              <li key={j.invoice_id} className="flex flex-wrap items-start justify-between gap-2 p-3 text-sm">
                <div className="min-w-0"><p className="font-semibold">{j.service} <span className="num text-xs font-normal text-ink-muted">{j.invoice} - {formatDate(j.date)}</span></p>
                  <p className="num text-xs text-ink-muted">{formatNumber(j.quantity)} {j.billing_unit} x {formatINR(j.rate)}{j.hours_on_job ? ` - ${formatNumber(j.hours_on_job)} h on job` : ''}{j.meter_start != null && j.meter_end != null ? ` - meter ${j.meter_start} to ${j.meter_end}` : ''}</p></div>
                <div className="num text-right text-xs"><p className="font-semibold">{formatINR(j.total)}</p><p className={j.outstanding > 0 ? 'text-danger' : 'text-success'}>{j.outstanding > 0 ? `${formatINR(j.outstanding)} due` : 'Paid'}</p></div>
              </li>
            ))}
          </ul>
          <p className="text-xs text-ink-muted">{data.tax_note} {data.upi_note}</p>
        </div>
      )}
    </Dialog>
  )
}
