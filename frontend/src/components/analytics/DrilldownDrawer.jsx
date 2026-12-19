import { Link } from 'react-router-dom'
import { ExternalLink, ListX } from 'lucide-react'
import { Drawer, EmptyState, ErrorState, SkeletonRows, StatusBadge, Table, TBody, Td, Th, THead, Tr } from '../ui'
import { useAsync } from '../../hooks/useAsync'
import { getDrilldown } from '../../services/analytics'
import { formatDate, formatINR, formatNumber } from '../../utils/format'
import { ExportButton } from './shared'

/** Click-through list of the bookings behind a chart bar / table row. drill = { dimension, value, label } | null */
export function DrilldownDrawer({ drill, params, onClose }) {
  const q = drill ? { ...params, dimension: drill.dimension, value: drill.value } : null
  const { data, loading, error, reload } = useAsync(() => getDrilldown(q), [JSON.stringify(q)], { enabled: !!drill })
  const rows = data?.rows || []
  const owed = rows.reduce((n, r) => n + (r.outstanding || 0), 0)
  return (
    <Drawer open={!!drill} onOpenChange={(o) => !o && onClose()} width="xl" title={drill ? drill.label : ''}
      description={drill ? `Bookings requested ${data ? `${data.range.start} to ${data.range.end}` : 'in this period'}` : ''}
      actions={drill && <ExportButton report="bookings" params={q} label="CSV" />}>
      <div className="p-4 sm:p-5">
        {error ? <ErrorState message={error} onRetry={reload} /> : loading && !data ? <SkeletonRows rows={6} /> : rows.length === 0 ? (
          <EmptyState icon={ListX} title="No bookings in this period" description="Try a wider date range." />
        ) : (
          <>
            <p className="mb-3 text-sm text-ink-soft"><b className="num">{rows.length}</b> booking(s){data.truncated ? ' (first 500 shown)' : ''}; unpaid balance on them <b className="num text-ink">{formatINR(owed)}</b></p>
            <div className="hidden overflow-hidden rounded-md border border-stone-200 bg-white md:block">
              <Table>
                <THead><tr><Th>Booking</Th><Th>Farmer</Th><Th>Service</Th><Th>Status</Th><Th align="right">Invoiced</Th><Th align="right">Owed</Th></tr></THead>
                <TBody>{rows.map((r) => (
                  <Tr key={r.id}>
                    <Td><Link to={`/bookings?booking=${r.id}`} className="inline-flex items-center gap-1 font-semibold text-forest-500 hover:underline">{r.reference}<ExternalLink className="h-3 w-3" aria-hidden /></Link><p className="text-xs text-ink-muted">{formatDate(r.requested_date)}</p></Td>
                    <Td><p>{r.farmer}</p><p className="text-xs text-ink-muted">{r.village}{r.crop !== 'Not recorded' ? ` - ${r.crop}` : ''}</p></Td>
                    <Td>{r.service}<p className="text-xs text-ink-muted">{formatNumber(r.quantity)}</p></Td>
                    <Td><StatusBadge kind="booking" status={r.status} /></Td>
                    <Td numeric>{r.invoiced === null ? '-' : formatINR(r.invoiced)}</Td>
                    <Td numeric className={r.outstanding > 0 ? 'font-semibold text-danger' : ''}>{r.outstanding === null ? '-' : formatINR(r.outstanding)}</Td>
                  </Tr>
                ))}</TBody>
              </Table>
            </div>
            <ul className="space-y-3 md:hidden">{rows.map((r) => (
              <li key={r.id} className="rounded-md border border-stone-200 bg-white p-3.5">
                <div className="flex items-center justify-between gap-2"><Link to={`/bookings?booking=${r.id}`} className="font-semibold text-forest-500">{r.reference}</Link><StatusBadge kind="booking" status={r.status} /></div>
                <p className="mt-1 text-sm">{r.farmer} - {r.service}</p>
                <p className="text-xs text-ink-muted">{r.village} - {formatDate(r.requested_date)}</p>
                <p className="num mt-2 text-xs text-ink-soft">Invoiced {r.invoiced === null ? '-' : formatINR(r.invoiced)}; owed <b className={r.outstanding > 0 ? 'text-danger' : ''}>{r.outstanding === null ? '-' : formatINR(r.outstanding)}</b></p>
              </li>
            ))}</ul>
          </>
        )}
      </div>
    </Drawer>
  )
}
