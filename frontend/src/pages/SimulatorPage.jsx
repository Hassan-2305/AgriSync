import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Badge, EmptyState, ErrorState, Panel, PageHeader, Skeleton } from '../components/ui'
import SimBanner from '../components/simulator/SimBanner'
import MetricsCompare from '../components/simulator/MetricsCompare'
import RunHistory from '../components/simulator/RunHistory'
import Timeline from '../components/simulator/Timeline'
import { RESULT_VIEWS } from '../components/simulator/ResultViews'
import { defaultsFor, ParamsForm, ScenarioCards } from '../components/simulator/ScenarioPicker'
import { KV, Reasons } from '../components/simulator/shared'
import { useAsync } from '../hooks/useAsync'
import { getRun, listRuns, listScenarios, runScenario } from '../services/simulator'
import { errorMessage } from '../utils/errors'
import { formatDateTime } from '../utils/format'

function RunHeader({ run }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge tone="warning">Simulated</Badge>
      <Badge tone={run.status === 'completed' ? 'success' : 'danger'}>{run.status}</Badge>
      <span className="num text-sm text-ink-muted">Seed <strong className="text-ink">{run.seed}</strong> · {formatDateTime(run.started_at)} · {run.duration_ms} ms · the same seed and inputs reproduce this result</span>
    </div>
  )
}

function Isolation({ iso }) {
  if (!iso) return null
  const rows = Object.keys(iso.counts_before || {}).sort()
  return (
    <Panel title="Isolation proof" caption="Live data check">
      <p className="text-sm text-ink-soft">{iso.method}. {iso.note}</p>
      <details className="mt-3">
        <summary className="inline-flex h-10 cursor-pointer items-center text-sm font-medium text-forest-700">Show the {iso.tables_checked} row counts compared</summary>
        <KV className="mt-2" rows={rows.map((k) => [k, `${iso.counts_before[k]} → ${iso.counts_after[k]}`])} />
      </details>
      <p className="mt-2 text-xs text-ink-muted">Database ID counters still advance when a run is rolled back, so booking and invoice numbers inside a result differ between runs; the records they name are never saved.</p>
    </Panel>
  )
}

export default function SimulatorPage() {
  const catalogue = useAsync(listScenarios, [])
  const runs = useAsync(listRuns, [])
  const [key, setKey] = useState(null)
  const [values, setValues] = useState({})
  const [running, setRunning] = useState(false)
  const [run, setRun] = useState(null)
  const resultRef = useRef(null)
  const scenarios = catalogue.data?.scenarios || []
  const scenario = scenarios.find((s) => s.key === key)

  useEffect(() => {
    if (scenarios.length && !key) { setKey(scenarios[0].key); setValues(defaultsFor(scenarios[0])) }
  }, [scenarios, key])

  const pick = (k) => { setKey(k); setValues(defaultsFor(scenarios.find((s) => s.key === k))) }

  const execute = async () => {
    const params = {}
    scenario.params.forEach((p) => {
      const v = values[p.key]
      if (v === '' || v === undefined || v === null) return
      params[p.key] = p.type === 'int' || p.type === 'float' ? Number(v) : v
    })
    setRunning(true)
    try {
      const body = await runScenario(scenario.key, params)
      setRun(body)
      runs.reload({ silent: true })
      if (body.status === 'completed') toast.success('Simulation finished. Live records untouched.')
      else toast.error('This simulation could not complete. See the message below.')
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      setTimeout(() => resultRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }), 60)
    } catch (err) { toast.error(errorMessage(err)) } finally { setRunning(false) }
  }

  const open = async (id) => {
    try {
      const body = await getRun(id)
      const s = scenarios.find((x) => x.key === body.scenario)
      setRun(body)
      if (s) { setKey(s.key); setValues({ ...defaultsFor(s), ...body.params }) }
    } catch (err) { toast.error(errorMessage(err)) }
  }

  const view = run && RESULT_VIEWS[run.scenario]

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Manager" title="Scenario simulator" description="Run the real scheduling, recovery, rental, field-work and finance engines on demo scenarios. Results are stored for review; live records are never changed." />
      <SimBanner />

      {catalogue.loading && <Skeleton className="h-40 w-full" />}
      {catalogue.error && <ErrorState message={catalogue.error} onRetry={catalogue.reload} />}
      {scenarios.length > 0 && (
        <>
          <ScenarioCards scenarios={scenarios} value={key} onChange={pick} />
          {scenario && <ParamsForm scenario={scenario} values={values} onChange={setValues} onRun={execute} running={running} />}
        </>
      )}

      <div ref={resultRef} className="scroll-mt-16 space-y-6">
        {run && (
          <>
            <Panel title={run.title} caption="Result (simulated)">
              <RunHeader run={run} />
              {run.status === 'failed' ? (
                <p role="alert" className="mt-3 rounded border border-danger-border bg-danger-soft p-3 text-sm text-danger">This run could not complete: {run.error}. Nothing was saved to live data.</p>
              ) : (
                <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-ink">
                  {run.narrative.map((n, i) => <li key={i} className="break-words">{n}</li>)}
                </ul>
              )}
              {run.assumptions?.length > 0 && <div className="mt-4"><Reasons title="Assumptions (stated, not hidden)" items={run.assumptions} /></div>}
            </Panel>
            {run.status === 'completed' && view && (
              <>
                <MetricsCompare before={run.metrics_before} after={run.metrics_after} beforeLabel={view.before} afterLabel={view.after} />
                <Timeline events={run.timeline} runId={run.id} />
                <view.View r={run.result} />
                <Isolation iso={run.isolation} />
              </>
            )}
          </>
        )}
        {!run && scenarios.length > 0 && <EmptyState title="No result yet" description="Choose a scenario, adjust the controls and press Run simulation." />}
      </div>

      <RunHistory runs={runs.data} activeId={run?.id} onOpen={open} onChanged={(clear) => { if (clear) setRun(null); runs.reload({ silent: true }) }} />
    </div>
  )
}
