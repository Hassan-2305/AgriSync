import { useMemo } from 'react'
import { MapContainer, Marker, Polygon, Tooltip, useMap } from 'react-leaflet'
import MarkerClusterGroup from 'react-leaflet-cluster'
import { useEffect } from 'react'
import { MapTiles, FitTo, ResizeWatcher, TileFailureNotice, INDORE, TONES, pinIcon, toLatLngs, useTileHealth } from './mapShared'

const JOB_TONE = { scheduled: TONES.scheduled, in_progress: TONES.in_progress }

function FlyTo({ target }) {
  const map = useMap()
  useEffect(() => {
    if (target) map.flyTo(target, Math.max(map.getZoom(), 15), { duration: 0.6 })
  }, [target, map])
  return null
}

const sel = (selected, type, id) => selected && selected.type === type && selected.id === id

/**
 * Operations map. Positions of jobs are the SCHEDULED field/village location, breakdowns are the LAST REPORTED location;
 * nothing here is live GPS.
 */
export function OperationsMap({ data, layers, villageId, status, selected, onSelect, flyTarget, className }) {
  const { tilesFailed, onLoad, onError } = useTileHealth()

  const fields = useMemo(() => data.fields.filter((f) => {
    if (villageId && f.village.id !== villageId) return false
    if (status && !(f.bookings_by_status?.[status] > 0)) return false
    return f.latitude != null
  }), [data, villageId, status])
  const jobs = useMemo(() => data.jobs.filter((j) => (!villageId || j.village_id === villageId) && (!status || j.status === status)), [data, villageId, status])
  const villages = useMemo(() => data.villages.filter((v) => v.latitude != null && (!villageId || v.id === villageId)), [data, villageId])
  const breakdowns = data.breakdowns

  const fitPoints = useMemo(() => {
    const pts = [[data.depot.latitude, data.depot.longitude], ...villages.map((v) => [v.latitude, v.longitude]),
      ...fields.map((f) => [f.latitude, f.longitude])]
    return villageId ? pts.slice(1) : pts
  }, [data, villages, fields, villageId])

  return (
    <div className={className}>
      <MapContainer center={INDORE} zoom={10} className="h-full w-full" zoomControl={false} preferCanvas>
        <MapTiles onLoad={onLoad} onError={onError} />
        <ResizeWatcher />
        <FitTo points={fitPoints} fitKey={`${villageId}|${status}|${data.generated_at}`} maxZoom={14} />
        <FlyTo target={flyTarget} />

        {layers.fields && fields.map((f) => {
          const ring = toLatLngs(f.geometry)
          const isSel = sel(selected, 'field', f.id)
          return ring.length >= 3 ? (
            <Polygon key={`fp${f.id}`} positions={ring} eventHandlers={{ click: () => onSelect({ type: 'field', id: f.id }) }}
              pathOptions={{ color: isSel ? '#D6A354' : '#173D2D', weight: isSel ? 3.5 : 2, fillColor: '#729B50', fillOpacity: isSel ? 0.55 : 0.35 }}>
              <Tooltip sticky>{f.name} - {f.farmer.name}</Tooltip>
            </Polygon>
          ) : null
        })}
        {layers.fields && (
          <MarkerClusterGroup chunkedLoading maxClusterRadius={40} showCoverageOnHover={false}>
            {fields.filter((f) => toLatLngs(f.geometry).length < 3).map((f) => (
              <Marker key={`fm${f.id}`} position={[f.latitude, f.longitude]} icon={pinIcon({ kind: 'job', color: TONES.field, selected: sel(selected, 'field', f.id), size: 26 })}
                eventHandlers={{ click: () => onSelect({ type: 'field', id: f.id }) }}>
                <Tooltip>{f.name} - {f.farmer.name}{f.location_kind === 'village_centre' ? ' (village centre)' : ''}</Tooltip>
              </Marker>
            ))}
          </MarkerClusterGroup>
        )}

        {layers.villages && villages.map((v) => (
          <Marker key={`v${v.id}`} position={[v.latitude, v.longitude]} zIndexOffset={200}
            icon={pinIcon({ kind: 'village', color: v.open_demand ? TONES.village : '#86816F', label: v.open_demand || '', selected: sel(selected, 'village', v.id), size: 30 + Math.min(v.open_demand, 8) * 2 })}
            eventHandlers={{ click: () => onSelect({ type: 'village', id: v.id }) }}>
            <Tooltip direction="top" offset={[0, -14]}>{v.name}: {v.open_demand} open {v.open_demand === 1 ? 'job' : 'jobs'}</Tooltip>
          </Marker>
        ))}

        {layers.jobs && (
          <MarkerClusterGroup chunkedLoading maxClusterRadius={32} showCoverageOnHover={false}>
            {jobs.map((j) => (
              <Marker key={`j${j.id}`} position={[j.latitude, j.longitude]} zIndexOffset={400}
                icon={pinIcon({ kind: 'job', color: JOB_TONE[j.status] || TONES.scheduled, selected: sel(selected, 'job', j.id), size: 28 })}
                eventHandlers={{ click: () => onSelect({ type: 'job', id: j.id }) }}>
                <Tooltip direction="top" offset={[0, -10]}>{j.reference} - {j.service} (scheduled location)</Tooltip>
              </Marker>
            ))}
          </MarkerClusterGroup>
        )}

        {layers.breakdowns && breakdowns.map((b) => (
          <Marker key={`b${b.id}`} position={[b.latitude, b.longitude]} zIndexOffset={600}
            icon={pinIcon({ kind: 'warn', color: TONES.breakdown, selected: sel(selected, 'breakdown', b.id), size: 30 })}
            eventHandlers={{ click: () => onSelect({ type: 'breakdown', id: b.id }) }}>
            <Tooltip direction="top" offset={[0, -12]}>Breakdown: {b.equipment || 'machine'} (last reported location)</Tooltip>
          </Marker>
        ))}

        <Marker position={[data.depot.latitude, data.depot.longitude]} zIndexOffset={800} icon={pinIcon({ kind: 'depot', color: TONES.depot, selected: sel(selected, 'depot', 0), size: 32 })}
          eventHandlers={{ click: () => onSelect({ type: 'depot', id: 0 }) }}>
          <Tooltip direction="top" offset={[0, -14]}>{data.depot.name}</Tooltip>
        </Marker>
      </MapContainer>
      {tilesFailed && <TileFailureNotice />}
    </div>
  )
}
