import { MapContainer, Marker, Polygon } from 'react-leaflet'
import { MapTiles, FitTo, ResizeWatcher, TileFailureNotice, pinIcon, toLatLngs, useTileHealth, TONES } from './mapShared'
import { cn } from '../../utils/cn'

/** Non-interactive preview of one field: its drawn boundary, or a point if only a location is known. */
export function FieldMiniMap({ geometry, latitude, longitude, className, height = 180 }) {
  const { tilesFailed, onLoad, onError } = useTileHealth()
  const ring = toLatLngs(geometry)
  const point = latitude != null && longitude != null ? [Number(latitude), Number(longitude)] : null
  if (!ring.length && !point) {
    return (
      <div className={cn('flex items-center justify-center rounded-md border border-dashed border-stone-300 bg-stone-50 px-4 text-center text-sm text-ink-muted', className)} style={{ height }}>
        No boundary or location saved for this field yet.
      </div>
    )
  }
  return (
    <div className={cn('relative isolate overflow-hidden rounded-md border border-stone-200', className)} style={{ height }}>
      <MapContainer center={ring[0] || point} zoom={16} zoomControl={false} dragging={false} scrollWheelZoom={false} doubleClickZoom={false}
        touchZoom={false} keyboard={false} attributionControl className="h-full w-full">
        <MapTiles onLoad={onLoad} onError={onError} />
        <ResizeWatcher />
        {ring.length >= 3 && <Polygon positions={ring} pathOptions={{ color: '#173D2D', weight: 2, fillColor: '#729B50', fillOpacity: 0.35 }} />}
        {!ring.length && point && <Marker position={point} icon={pinIcon({ kind: 'job', color: TONES.field })} interactive={false} />}
        <FitTo points={ring.length ? ring : [point]} fitKey={ring.length + String(point)} maxZoom={17} padding={20} />
      </MapContainer>
      {tilesFailed && <TileFailureNotice />}
    </div>
  )
}
