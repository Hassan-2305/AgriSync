import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ReceiptText, Search, Wallet } from 'lucide-react'
import {
  Button, EmptyState, ErrorState, Input, PageHeader, Pagination, Panel, SkeletonRows, StatusBadge, Table, TBody, Td, Th, THead, Tabs, Tr,
} from '../components/ui'
import { BillingKpis } from '../components/billing/BillingKpis'
import { InvoiceDrawer } from '../components/billing/InvoiceDrawer'
import { RecordPaymentDialog } from '../components/billing/RecordPaymentDialog'
import { useAsync } from '../hooks/useAsync'
import { useDebounce } from '../hooks/useDebounce'
import { invoiceSummary, listInvoices } from '../services/invoices'
import { formatDate, formatINR, formatNumber } from '../utils/format'
import { cn } from '../utils/cn'

const PAGE_SIZE = 20
const TABS = [{ value: '', label: 'All' }, { value: 'unpaid', label: 'Unpaid' }, { value: 'partial', label: 'Partly paid' }, { value: 'paid', label: 'Paid' }, { value: 'overdue', label: 'Overdue' }]

const Owed = ({ value }) => <span className={cn('num font-semibold', value > 0 ? 'text-danger' : 'text-ink-faint')}>{value > 0 ? formatINR(value) : '-'}</span>
const Rate = ({ inv }) => <>{formatNumber(inv.quantity)} {inv.billing_unit} x {formatINR(inv.rate)}</>

export default function BillingPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const openId = Number(searchParams.get('invoice')) || null

  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [payTarget, setPayTarget] = useState(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const debouncedSearch = useDebounce(search)

  useEffect(() => { setPage(1) }, [status, debouncedSearch])

  const params = { status: status && status !== 'overdue' ? status : undefined, overdue: status === 'overdue' ? 1 : undefined, search: debouncedSearch || undefined, ordering: '-created_at', page, page_size: PAGE_SIZE }
  const { data, loading, error, reload } = useAsync(() => listInvoices(params), [JSON.stringify(params)])
  const summary = useAsync(invoiceSummary)

  const openInvoice = (inv) => setSearchParams({ invoice: inv.id })
  const afterPayment = () => { reload({ silent: true }); summary.reload({ silent: true }); setRefreshKey((k) => k + 1) }

  const rows = data?.results ?? []
  const filtered = !!(status || debouncedSearch)
  const payButton = (inv) => inv.outstanding > 0
    ? <Button size="sm" variant="secondary" icon={<Wallet className="h-3.5 w-3.5" />} onClick={(e) => { e.stopPropagation(); setPayTarget(inv) }} aria-label={`Record payment for ${inv.reference}`}>Record payment</Button>
    : null

  return (
    <>
      <PageHeader eyebrow="Finance" title="Billing" description="Invoices raised for completed jobs, what has been collected and what is still owed." />

      <div className="space-y-6">
        {summary.error ? <Panel><ErrorState message={summary.error} onRetry={summary.reload} /></Panel> : <BillingKpis summary={summary.data} loading={summary.loading && !summary.data} />}

        {summary.data && (Number(summary.data.overdue) > 0 || Number(summary.data.deferred) > 0) && (
          <div className="grid gap-3 sm:grid-cols-2">
            <button type="button" onClick={() => setStatus('overdue')} className="rounded-lg border border-danger-border bg-danger-soft px-4 py-3 text-left transition-colors duration-150 hover:bg-danger-soft/70">
              <p className="micro-label">Overdue (past due date)</p><p className="font-kpi num text-2xl text-danger">{formatINR(summary.data.overdue)}</p></button>
            <div className="rounded-lg border border-harvest-200 bg-harvest-50 px-4 py-3">
              <p className="micro-label">Promised after harvest</p><p className="font-kpi num text-2xl text-ink">{formatINR(summary.data.deferred)}</p></div>
          </div>
        )}

        <Panel flush>
          <div className="flex flex-col gap-2 border-b border-stone-200 px-3 pt-2 md:flex-row md:items-center md:justify-between md:pb-0">
            <Tabs className="-mb-px overflow-x-auto border-b-0" tabs={TABS} value={status} onChange={setStatus} />
            <div className="relative pb-2 md:w-72 md:pb-0">
              <Search className="pointer-events-none absolute left-3 top-[1.25rem] h-4 w-4 -translate-y-1/2 text-ink-faint md:top-1/2" aria-hidden />
              <Input aria-label="Search invoices by reference or farmer" placeholder="Search reference or farmer" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>

          {loading && !data ? <SkeletonRows /> : error ? <ErrorState message={error} onRetry={reload} /> : rows.length === 0 ? (
            <EmptyState icon={ReceiptText} title={filtered ? 'No invoices match these filters' : 'No invoices yet'}
              description={filtered ? 'Try another status or search term.' : 'An invoice is created automatically when a job is completed.'} />
          ) : (
            <div className={cn(loading && 'opacity-60 transition-opacity')}>
              <div className="hidden md:block">
                <Table>
                  <THead>
                    <Tr>
                      <Th>Invoice</Th><Th>Farmer</Th><Th>Service</Th><Th align="right">Total</Th><Th align="right">Paid</Th><Th align="right">Outstanding</Th><Th>Due</Th><Th>Status</Th><Th><span className="sr-only">Actions</span></Th>
                    </Tr>
                  </THead>
                  <TBody>
                    {rows.map((inv) => (
                      <Tr key={inv.id} onClick={() => openInvoice(inv)}>
                        <Td><p className="num font-mono text-[13px] font-bold tracking-tight text-forest-700">{inv.reference}</p><p className="num text-xs text-ink-muted">{formatDate(inv.created_at)}</p></Td>
                        <Td><p className="font-semibold">{inv.farmer_name}</p><p className="text-xs text-ink-muted">{inv.village_name}</p></Td>
                        <Td><p>{inv.service_name}</p><p className="num text-xs text-ink-muted"><Rate inv={inv} /></p></Td>
                        <Td numeric className="font-display font-bold">{formatINR(inv.total_amount)}</Td>
                        <Td numeric className="text-success">{formatINR(inv.amount_paid)}</Td>
                        <Td numeric><Owed value={inv.outstanding} /></Td>
                        <Td className="num whitespace-nowrap text-xs">{inv.status === 'paid' ? '-' : inv.deferred_until_harvest ? <span className="text-ink-muted">After harvest<br />{inv.expected_payment_date ? formatDate(inv.expected_payment_date) : ''}</span> : <span className={inv.overdue ? 'font-bold text-danger' : 'text-ink-muted'}>{inv.due_date ? formatDate(inv.due_date) : '-'}{inv.overdue && <><br />Overdue</>}</span>}</Td>
                        <Td><StatusBadge kind="invoice" status={inv.status} /></Td>
                        <Td className="text-right">{payButton(inv)}</Td>
                      </Tr>
                    ))}
                  </TBody>
                </Table>
              </div>

              <ul className="divide-y divide-stone-200 md:hidden">
                {rows.map((inv) => (
                  <li key={inv.id} className={cn('border-l-4 p-4', inv.status==='paid' ? 'border-l-leaf' : inv.status==='partial' ? 'border-l-harvest' : 'border-l-danger')}>
                    <button type="button" onClick={() => openInvoice(inv)} className="block w-full text-left">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0"><p className="num font-mono text-[13px] font-bold text-forest-700">{inv.reference}</p><p className="truncate text-sm">{inv.farmer_name} <span className="text-ink-muted">- {inv.village_name}</span></p></div>
                        <StatusBadge kind="invoice" status={inv.status} />
                      </div>
                      {inv.overdue && <p className="mt-1 text-xs font-bold text-danger">Overdue since {formatDate(inv.due_date)}</p>}
                      <p className="mt-1 text-xs text-ink-muted">{inv.service_name} - <span className="num"><Rate inv={inv} /></span></p>
                      <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                        <div><p className="micro-label">Total</p><p className="num mt-0.5 font-semibold">{formatINR(inv.total_amount)}</p></div>
                        <div><p className="micro-label">Paid</p><p className="num mt-0.5 font-semibold text-success">{formatINR(inv.amount_paid)}</p></div>
                        <div><p className="micro-label">Owes</p><p className="mt-0.5"><Owed value={inv.outstanding} /></p></div>
                      </div>
                    </button>
                    {inv.outstanding > 0 && <div className="mt-3">{payButton(inv)}</div>}
                  </li>
                ))}
              </ul>
              <Pagination page={page} count={data.count} pageSize={PAGE_SIZE} onPageChange={setPage} />
            </div>
          )}
        </Panel>
      </div>

      <InvoiceDrawer invoiceId={openId} refreshKey={refreshKey} onClose={() => setSearchParams({})} onRecordPayment={setPayTarget} onChanged={() => { reload({ silent: true }); summary.reload({ silent: true }) }} />
      <RecordPaymentDialog open={!!payTarget} onOpenChange={(o) => !o && setPayTarget(null)} invoice={payTarget} onSaved={afterPayment} />
    </>
  )
}
