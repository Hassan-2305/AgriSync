import { Info } from 'lucide-react'
import { ErrorState, PageHeader, Panel, SkeletonRows, Table, TBody, Td, Th, THead, Tr } from '../components/ui'
import { ActiveToggle, PriceEditor, workRate } from '../components/settings/ServicePriceRow'
import { useAsync } from '../hooks/useAsync'
import { useAuth } from '../services/auth'
import { listServices } from '../services/serviceCatalog'
import { listLandUnits } from '../services/villages'
import { formatNumber } from '../utils/format'

const Needs = ({ list }) => <div className="flex flex-wrap gap-1">{list.length ? list.map((r) => <span key={r} className="rounded-full bg-forest-50 px-2 py-0.5 text-[11px] font-semibold text-forest-700 ring-1 ring-inset ring-forest-200">{r}</span>) : <span className="text-ink-faint">-</span>}</div>

export default function SettingsPage() {
  const { isManager } = useAuth()
  const services = useAsync(listServices)
  const landUnits = useAsync(listLandUnits)
  const onSaved = () => services.reload({ silent: true })

  const list = services.data ?? []

  return (
    <>
      <PageHeader eyebrow="System" title="Settings" description="The service price list and the land units used when farmers state their area." />

      <div className="space-y-6">
        <Panel title="Service price list" caption="Pricing" flush>
          <p className="flex items-start gap-2 border-b border-harvest-200 bg-gradient-to-r from-harvest-50 to-white px-4 py-3 text-sm text-harvest-700">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Changing a price affects new bookings only; existing bookings keep their agreed rate.
          </p>
          {services.loading && !services.data ? <SkeletonRows rows={5} /> : services.error ? <ErrorState message={services.error} onRetry={services.reload} /> : (
            <>
              <div className="hidden md:block">
                <Table>
                  <THead>
                    <Tr><Th>Service</Th><Th>Needs</Th><Th>Work rate</Th><Th>Status</Th><Th align="right">Unit price</Th></Tr>
                  </THead>
                  <TBody>
                    {list.map((s) => (
                      <Tr key={s.id} className={s.is_active ? '' : 'bg-stone-50 opacity-70'}>
                        <Td className="max-w-xs"><p className="font-display text-[15px] font-bold">{s.name}</p><p className="text-xs text-ink-muted">{s.description}</p></Td>
                        <Td className="max-w-xs"><Needs list={s.requirements} /></Td>
                        <Td className="num whitespace-nowrap text-xs text-ink-soft">{workRate(s)}</Td>
                        <Td><ActiveToggle service={s} canEdit={isManager} onSaved={onSaved} /></Td>
                        <Td align="right"><PriceEditor service={s} canEdit={isManager} onSaved={onSaved} /></Td>
                      </Tr>
                    ))}
                  </TBody>
                </Table>
              </div>
              <ul className="divide-y divide-stone-200 md:hidden">
                {list.map((s) => (
                  <li key={s.id} className="space-y-3 p-4">
                    <div><p className="font-display text-base font-bold">{s.name}</p><p className="text-xs text-ink-muted">{s.description}</p></div>
                    <dl className="grid grid-cols-2 gap-3 text-xs">
                      <div><dt className="micro-label">Needs</dt><dd className="mt-1"><Needs list={s.requirements} /></dd></div>
                      <div><dt className="micro-label">Work rate</dt><dd className="num mt-0.5 text-ink-soft">{workRate(s)}</dd></div>
                    </dl>
                    <div className="flex items-center justify-between gap-2">
                      <ActiveToggle service={s} canEdit={isManager} onSaved={onSaved} />
                      <PriceEditor service={s} canEdit={isManager} onSaved={onSaved} />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Panel>

        <Panel title="Land units" caption="Read-only" flush>
          <p className="flex items-start gap-2 border-b border-stone-200 bg-stone-50 px-4 py-3 text-sm text-ink-soft">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-ink-faint" aria-hidden />Conversion factors are edited in Django admin, because a bigha differs by district.
          </p>
          {landUnits.loading && !landUnits.data ? <SkeletonRows rows={3} /> : landUnits.error ? <ErrorState message={landUnits.error} onRetry={landUnits.reload} /> : (
            <Table>
              <THead><Tr><Th>Unit</Th><Th>Code</Th><Th align="right">Acres per unit</Th><Th>Note</Th></Tr></THead>
              <TBody>
                {(landUnits.data ?? []).map((u) => (
                  <Tr key={u.id}>
                    <Td className="font-semibold">{u.name}</Td>
                    <Td className="num text-ink-muted">{u.code}</Td>
                    <Td numeric>{formatNumber(u.acres_per_unit)}</Td>
                    <Td className="min-w-[14rem] text-xs text-ink-muted">{u.note || '-'}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </Panel>
      </div>
    </>
  )
}
