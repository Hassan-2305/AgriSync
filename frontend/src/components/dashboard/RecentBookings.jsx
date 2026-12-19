import { Link } from 'react-router-dom'
import { ClipboardList } from 'lucide-react'
import { EmptyState, StatusBadge, Table, TBody, Td, Th, THead, Tr } from '../ui'
import { formatDate, formatINR } from '../../utils/format'

export function RecentBookings({ rows }) {
  if (!rows.length) return <EmptyState icon={ClipboardList} title="No bookings yet" description="New farmer requests will show up here." />
  return (
    <>
      <div className="hidden md:block">
        <Table>
          <THead><Tr><Th>Reference</Th><Th>Farmer</Th><Th>Service</Th><Th>Needed on</Th><Th align="right">Estimate</Th><Th>Status</Th></Tr></THead>
          <TBody>
            {rows.map((b) => (
              <Tr key={b.id}>
                <Td className="num whitespace-nowrap font-semibold"><Link to="/bookings" className="text-forest-500 underline-offset-2 hover:underline">{b.reference}</Link></Td>
                <Td><span className="font-medium">{b.farmer_name}</span><span className="block text-xs text-ink-muted">{b.village_name}</span></Td>
                <Td>{b.service_name}</Td>
                <Td className="num whitespace-nowrap">{formatDate(b.requested_date)}</Td>
                <Td numeric>{formatINR(b.estimated_amount)}</Td>
                <Td><StatusBadge kind="booking" status={b.status} /></Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      </div>
      <ul className="divide-y divide-stone-200 md:hidden">
        {rows.map((b) => (
          <li key={b.id} className="flex items-start justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="num text-xs font-bold">{b.reference}</p>
              <p className="truncate text-sm font-semibold">{b.farmer_name}</p>
              <p className="truncate text-xs text-ink-muted">{b.service_name} - {formatDate(b.requested_date)}</p>
            </div>
            <div className="shrink-0 text-right">
              <StatusBadge kind="booking" status={b.status} />
              <p className="num mt-1 text-sm font-semibold">{formatINR(b.estimated_amount)}</p>
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}
