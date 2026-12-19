import { useEffect, useMemo, useRef, useState } from 'react'
import { MapContainer, Marker, Polygon, Polyline, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import area from '@turf/area'
import { polygon as turfPolygon } from '@turf/helpers'
import { Eraser, Save, Undo2 } from 'lucide-react'
import { Button } from '../ui'
import { MapTiles, FitTo, ResizeWatcher, TileFailureNotice, ESTIMATE_LABEL, INDORE, toGeometry, toLatLngs, useTileHealth } from './mapShared'
import { validateBoundary } from '../../services/geo'
import { errorMessage } from '../../utils/errors'
import { useDebounce } from '../../hooks/useDebounce'

const ACRE_M2 = 4046.8564224
const vertexIcon = L.divIcon({ className: 'kf-pin', html: '<div style="width:16px;height:16px;border-radius:50%;background:#fff;border:3px solid #173D2D;box-shadow:0 1px 4px rgba(0,0,0,.4)"></div>', iconSize: [16, 16], iconAnchor: [8, 8] })
const midIcon = L.divIcon({ className: 'kf-pin', html: '<div style="width:10px;height:10px;border-radius:50%;background:#D6A354;border:2px solid #fff;opacity:.9"></div>', iconSize: [10, 10], iconAnchor: [5, 5] })

function ClickToAdd({ onAdd }) {
  useMapEvents({ click: (e) => onAdd([e.latlng.lat, e.latlng.lng]) })
  return null
}

/**
 * Tiny vertex editor: click the map to add corners, drag a corner to move it, click a gold midpoint to insert a corner,
 * double-click a corner to delete it. Live acres use @turf/area; the server re-validates (self-crossing, size) before saving.
 */
export function FieldBoundaryEditor({ initialGeometry, center, declaredAcres, onSave, onCancel, saving, height = 420 }) {
  const [points, setPoints] = useState(() => toLatLngs(initialGeometry))
  const { tilesFailed, onLoad, onError } = useTileHealth()
  const [serverCheck, setServerCheck] = useState({ error: null, acres: null })
  const geometry = useMemo(() => (points.length >= 3 ? toGeometry(points) : null), [points])
  const liveAcres = useMemo(() => {
    if (!geometry) return null
    try { return area(turfPolygon(geometry.coordinates)) / ACRE_M2 } catch { return null }
  }, [geometry])
  const debounced = useDebounce(geometry, 450)
  const reqId = useRef(0)

  useEffect(() => {
    if (!debounced) { setServerCheck({ error: null, acres: null }); return }
    const id = ++reqId.current
    validateBoundary(debounced)
      .then((r) => id === reqId.current && setServerCheck({ error: null, acres: r.acres }))
      .catch((e) => id === reqId.current && setServerCheck({ error: errorMessage(e), acres: null }))
  }, [debounced])

  const moveTo = (i, ll) => setPoints((p) => p.map((x, k) => (k === i ? [ll.lat, ll.lng] : x)))
  const mids = points.length >= 2 ? points.map((p, i) => {
    const q = points[(i + 1) % points.length]
    return [i, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]]
  }) : []
  const diff = liveAcres != null && declaredAcres ? ((liveAcres - declaredAcres) / declaredAcres) * 100 : null
  const canSave = !!geometry && !serverCheck.error && !saving

  return (
    <div className="space-y-3">
      <div className="relative isolate overflow-hidden rounded-md border border-stone-200" style={{ height }}>
        <MapContainer center={center || INDORE} zoom={center ? 17 : 11} className="h-full w-full" doubleClickZoom={false}>
          <MapTiles onLoad={onLoad} onError={onError} />
          <ResizeWatcher />
          <ClickToAdd onAdd={(ll) => setPoints((p) => [...p, ll])} />
          {points.length >= 3 && <Polygon positions={points} pathOptions={{ color: serverCheck.error ? '#B4432F' : '#173D2D', weight: 2.5, fillColor: '#729B50', fillOpacity: 0.3 }} />}
          {points.length === 2 && <Polyline positions={points} pathOptions={{ color: '#173D2D', weight: 2.5 }} />}
          {mids.map(([i, ll]) => (
            <Marker key={`m${i}-${points.length}`} position={ll} icon={midIcon} keyboard={false}
              eventHandlers={{ click: () => setPoints((p) => [...p.slice(0, i + 1), ll, ...p.slice(i + 1)]) }} />
          ))}
          {points.map((p, i) => (
            <Marker key={`v${i}-${points.length}`} position={p} icon={vertexIcon} draggable
              eventHandlers={{ dragend: (e) => moveTo(i, e.target.getLatLng()), dblclick: () => setPoints((pts) => pts.filter((_, k) => k !== i)) }} />
          ))}
          <FitTo points={points.length ? points : [center]} fitKey={initialGeometry ? 'init' : 'none'} maxZoom={18} />
        </MapContainer>
        {tilesFailed && <TileFailureNotice />}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 text-sm" aria-live="polite">
          {geometry ? (
            <>
              <span className="font-display text-lg font-bold">{(serverCheck.acres ?? liveAcres ?? 0).toFixed(2)} acres</span>
              <span className="ml-2 text-ink-muted">estimated{declaredAcres ? ` vs ${Number(declaredAcres).toFixed(2)} recorded` : ''}{diff != null && Math.abs(diff) >= 1 ? ` (${diff > 0 ? '+' : ''}${diff.toFixed(0)}%)` : ''}</span>
            </>
          ) : (
            <span className="text-ink-muted">Click the map to place at least 3 corners of the field.</span>
          )}
          {serverCheck.error && <p className="mt-1 text-danger">{serverCheck.error}</p>}
          <p className="mt-0.5 text-xs text-ink-faint">{ESTIMATE_LABEL}. Drag corners to adjust, click gold dots to add a corner, double-click a corner to delete it.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" icon={<Undo2 className="h-4 w-4" />} onClick={() => setPoints((p) => p.slice(0, -1))} disabled={!points.length}>Undo</Button>
          <Button variant="secondary" size="sm" icon={<Eraser className="h-4 w-4" />} onClick={() => setPoints([])} disabled={!points.length}>Clear</Button>
          {onCancel && <Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>}
          <Button size="sm" icon={<Save className="h-4 w-4" />} loading={saving} disabled={!canSave} onClick={() => onSave(geometry)}>Save boundary</Button>
        </div>
      </div>
    </div>
  )
}
