import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PageHeader, Tabs } from '../components/ui'
import { RangeFilter, toParams } from '../components/analytics/RangeFilter'
import { ProfitabilityTab } from '../components/analytics/ProfitabilityTab'
import { VillagesTab } from '../components/analytics/VillagesTab'
import { DemandTab } from '../components/analytics/DemandTab'
import { DowntimeTab, ServiceLevelTab } from '../components/analytics/ServiceLevelTab'
import { useLocalStorage } from '../hooks/useLocalStorage'

const TABS = [
  { value: 'machines', label: 'Machine profitability' },
  { value: 'villages', label: 'Villages and dues' },
  { value: 'demand', label: 'Demand and seasons' },
  { value: 'service', label: 'Service levels' },
  { value: 'downtime', label: 'Downtime' },
]

export default function AnalyticsPage() {
  const [search, setSearch] = useSearchParams()
  const tab = TABS.some((t) => t.value === search.get('tab')) ? search.get('tab') : 'machines'
  const [range, setRange] = useLocalStorage('kf_analytics_range', { range: 'month' })
  const params = useMemo(() => toParams(range), [range])
  // Seasonal demand needs a long view: short ranges fall back to the last 12 months.
  const seasonParams = ['today', 'week', 'month'].includes(params.range) ? { range: 'last12' } : params

  return (
    <>
      <PageHeader eyebrow="Owner's view" title="Analytics"
        description="Which machines earn their keep, where the money and the demand are, and how reliably the work gets done. Every figure is calculated from your own bookings, invoices, fuel, wages and maintenance records." />
      <div className="mb-5"><RangeFilter value={range} onChange={setRange} includeLast12 /></div>
      <Tabs className="mb-5 overflow-x-auto" tabs={TABS} value={tab} onChange={(v) => setSearch({ tab: v }, { replace: true })} />
      <div role="tabpanel" key={tab} className="rise">
        {tab === 'machines' && <ProfitabilityTab params={params} />}
        {tab === 'villages' && <VillagesTab params={params} />}
        {tab === 'demand' && (
          <>
            {seasonParams !== params && <p className="mb-3 text-xs text-ink-muted">Seasonal demand always covers at least the last 12 months, whatever short range is selected above.</p>}
            <DemandTab params={params} seasonParams={seasonParams} />
          </>
        )}
        {tab === 'service' && <ServiceLevelTab params={params} />}
        {tab === 'downtime' && <DowntimeTab params={params} />}
      </div>
    </>
  )
}
