import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Info, Layers, PanelRightClose, X } from 'lucide-react'
import { Badge, Button, Dialog, ErrorState, PageHeader, Select, Skeleton } from '../components/ui'
import { OperationsMap } from '../components/map/OperationsMap'
import { MapLegend } from '../components/map/MapLegend'
import { FieldDetailPanel } from '../components/map/FieldDetailPanel'
import { FieldBoundaryEditor } from '../components/map/FieldBoundaryEditor'
import { BreakdownDetail, DepotDetail, JobDetail, VillageDetail } from '../components/map/MapDetails'
import { ESTIMATE_LABEL } from '../components/map/mapShared'
import { useAsync } from '../hooks/useAsync'
import { useIsDesktop } from '../hooks/useMediaQuery'
import { useAuth } from '../services/auth'
import { getFieldGeo, getMapOverview, saveFieldBoundary } from '../services/geo'
import { errorMessage } from '../utils/errors'
import { cn } from '../utils/cn'

const STATUS_OPTIONS = [{ value: '', label: 'All booking statuses' }, { value: 'pending', label: 'Pending' }, { value: 'scheduled', label: 'Scheduled' },
  { value: 'in_progress', label: 'In progress' }, { value: 'completed', label: 'Completed' }]

export default function FieldMapPage() {
  const { isManager } = useAuth()
  const isDesktop = useIsDesktop()
  const [params, setParams] = useSearchParams()
  const { data, loading, error, reload } = useAsync(() => getMapOverview(3), [])
  const [layers, setLayers] = useState({ villages: true, fields: true, jobs: true, breakdowns: true })
  const [villageId, setVillageId] = useState(0)
  const [status, setStatus] = useState('')
  const [selected, setSelected] = useState(null)
  const [flyTarget, setFlyTarget] = useState(null)
  const [editing, setEditing] = useState(null) // { field }
  const [saving, setSaving] = useState(false)
  const [detailKey, setDetailKey] = useState(0)

  // ?field=<id> focuses a field once data has loaded
  const focusId = Number(params.get('field')) || null
  useEffect(() => {
    if (!data || !focusId) return
    const f = data.fields.find((x) => x.id === focusId)
    if (f) {
      setSelected({ type: 'field', id: f.id })
      if (f.latitude != null) setFlyTarget([f.latitude, f.longitude])
    }
  }, [data, focusId])

  const select = useCallback((sel) => {
    setSelected(sel)
    if (!data || !sel) return
    const pool = { field: data.fields, village: data.villages, job: data.jobs, breakdown: data.breakdowns }[sel.type]
    const item = pool?.find((x) => x.id === sel.id)
    if (item?.latitude != null) setFlyTarget([item.latitude, item.longitude])
    if (sel.type === 'field') setParams({ field: sel.id }, { replace: true })
    else if (params.has('field')) setParams({}, { replace: true })
  }, [data, params, setParams])

  const counts = useMemo(() => data && ({
    villages: data.villages.filter((v) => v.latitude != null).length, fields: data.fields.length, jobs: data.jobs.length, breakdowns: data.breakdowns.length,
  }), [data])

  const openEditor = async (fieldId) => {
    try { setEditing({ field: await getFieldGeo(fieldId) }) } catch (e) { toast.error(errorMessage(e)) }
  }
  const saveBoundary = async (geometry) => {
    setSaving(true)
    try {
      await saveFieldBoundary(editing.field.id, geometry)
      toast.success('Boundary saved')
      setEditing(null)
      setDetailKey((k) => k + 1)
      reload({ silent: true })
    } catch (e) { toast.error(errorMessage(e)) } finally { setSaving(false) }
  }

  const detail = (() => {
    if (!data || !selected) return null
    if (selected.type === 'field') return <FieldDetailPanel fieldId={selected.id} canEdit={isManager} onEditBoundary={() => openEditor(selected.id)} reloadKey={detailKey} />
    if (selected.type === 'village') { const v = data.villages.find((x) => x.id === selected.id); return v && <VillageDetail village={v} fields={data.fields} jobs={data.jobs} onFilter={setVillageId} onSelect={select} /> }
    if (selected.type === 'job') { const j = data.jobs.find((x) => x.id === selected.id); return j && <JobDetail job={j} onSelect={select} /> }
    if (selected.type === 'breakdown') { const b = data.breakdowns.find((x) => x.id === selected.id); return b && <BreakdownDetail b={b} /> }
    if (selected.type === 'depot') return <DepotDetail depot={data.depot} />
    return null
  })()

  const controls = data && (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
        <Select aria-label="Village filter" value={villageId} onChange={(e) => setVillageId(Number(e.target.value))}
          options={[{ value: 0, label: 'All villages' }, ...data.villages.map((v) => ({ value: v.id, label: v.name }))]} />
        <Select aria-label="Booking status filter" value={status} onChange={(e) => setStatus(e.target.value)} options={STATUS_OPTIONS} />
      </div>
      <MapLegend layers={layers} counts={counts} onToggle={(k) => setLayers((l) => ({ ...l, [k]: !l[k] }))} />
    </div>
  )

  const notice = data && (
    <p className="flex gap-2 rounded-md bg-stone-100 px-3 py-2 text-xs leading-relaxed text-ink-muted">
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>{data.meta.notice} {ESTIMATE_LABEL}.{!data.meta.fleet_breakdown_source && ' Breakdown locations are unavailable until the fleet module is set up.'}</span>
    </p>
  )

  return (
    <div>
      <PageHeader eyebrow="Operations" title="Field map" description="Villages, farmer fields and the next three days of scheduled jobs on one map."
        actions={data && <Badge tone="neutral">Planned locations - no live GPS</Badge>} />

      {error && <ErrorState message={error} onRetry={reload} />}
      {loading && <Skeleton className="mt-4 h-[60dvh] w-full" />}

      {data && (
        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
          {/* Map: full-bleed on phones */}
          <div className="relative isolate -mx-3 h-[calc(100dvh-15rem)] min-h-[420px] overflow-hidden border-y border-stone-200 bg-stone-100 sm:mx-0 sm:rounded-md sm:border lg:h-[calc(100dvh-13rem)]">
            <OperationsMap className="absolute inset-0" data={data} layers={layers} villageId={villageId} status={status}
              selected={selected} onSelect={select} flyTarget={flyTarget} />
            {!isDesktop && (
              <details className="absolute left-3 top-3 z-[600] w-60 rounded-md border border-stone-200 bg-white/95 shadow-md backdrop-blur">
                <summary className="flex min-h-[44px] cursor-pointer items-center gap-2 px-3 text-sm font-semibold"><Layers className="h-4 w-4" />Filters and legend</summary>
                <div className="space-y-3 border-t border-stone-200 p-3">{controls}{notice}</div>
              </details>
            )}
            {!isDesktop && detail && (
              <div className="absolute inset-x-0 bottom-0 z-[700] max-h-[62%] overflow-y-auto rounded-t-xl border-t border-stone-200 bg-canvas shadow-xl thin-scroll animate-fade-in" role="dialog" aria-label="Details">
                <button type="button" aria-label="Close details" onClick={() => setSelected(null)} className="sticky top-0 z-10 float-right m-2 flex h-9 w-9 items-center justify-center rounded-full bg-white shadow"><X className="h-4 w-4" /></button>
                <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-stone-300" aria-hidden />
                {detail}
              </div>
            )}
          </div>

          {/* Desktop side panel */}
          {isDesktop && (
            <aside className="flex h-[calc(100dvh-13rem)] flex-col overflow-hidden rounded-md border border-stone-200 bg-white shadow-sm">
              {detail ? (
                <>
                  <div className="flex items-center justify-between border-b border-stone-200 px-4 py-2">
                    <span className="micro-label">Details</span>
                    <button type="button" aria-label="Close details" onClick={() => { setSelected(null); if (params.has('field')) setParams({}, { replace: true }) }} className="flex h-8 w-8 items-center justify-center rounded-md text-ink-muted hover:bg-stone-100"><PanelRightClose className="h-4 w-4" /></button>
                  </div>
                  <div className="thin-scroll flex-1 overflow-y-auto bg-canvas">{detail}</div>
                </>
              ) : (
                <div className="thin-scroll flex-1 space-y-5 overflow-y-auto p-4">
                  <div><p className="micro-label">Filters and layers</p><div className="mt-2">{controls}</div></div>
                  {notice}
                  <p className="text-sm text-ink-muted">Click a village, field, job or breakdown on the map for details.</p>
                </div>
              )}
            </aside>
          )}
        </div>
      )}

      <Dialog open={!!editing} onOpenChange={(o) => !o && !saving && setEditing(null)} size="xl"
        title={editing ? `Boundary: ${editing.field.name}` : ''} description={`${ESTIMATE_LABEL}.`}>
        {editing && (
          <FieldBoundaryEditor initialGeometry={editing.field.geometry} declaredAcres={editing.field.declared_acres}
            center={editing.field.latitude != null ? [editing.field.latitude, editing.field.longitude] : null}
            saving={saving} onSave={saveBoundary} onCancel={() => setEditing(null)} height={380} />
        )}
      </Dialog>
    </div>
  )
}
