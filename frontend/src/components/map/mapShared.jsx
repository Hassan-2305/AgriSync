import { useCallback, useEffect, useMemo, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { TileLayer, useMap } from 'react-leaflet'

export const OSM_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
export const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
export const ESTIMATE_LABEL = 'Map-derived estimate, not a certified land survey'
export const INDORE = [22.7196, 75.8577]

/** Tile layer that reports when tiles cannot be fetched (offline / blocked) so the page can say so instead of showing grey. */
export function useTileHealth() {
  const [state, setState] = useState({ ok: 0, failed: 0 })
  const onLoad = useCallback(() => setState((s) => (s.ok > 4 ? s : { ...s, ok: s.ok + 1 })), [])
  const onError = useCallback(() => setState((s) => (s.failed > 6 ? s : { ...s, failed: s.failed + 1 })), [])
  return { tilesFailed: state.failed >= 4 && state.ok === 0, onLoad, onError }
}

export function MapTiles({ onLoad, onError }) {
  const handlers = useMemo(() => ({ tileload: onLoad, tileerror: onError }), [onLoad, onError])
  return <TileLayer url={OSM_URL} attribution={OSM_ATTRIBUTION} maxZoom={19} eventHandlers={handlers} />
}

export function TileFailureNotice() {
  return (
    <div role="status" className="pointer-events-none absolute inset-x-0 top-3 z-[500] mx-auto w-fit max-w-[90%] rounded-md border border-warning-border bg-warning-soft px-3 py-2 text-xs font-medium text-warning shadow-md">
      Map background could not load (offline or blocked). Markers and boundaries still show; the base map will return when the connection does.
    </div>
  )
}

/** Fit the view to a list of [lat, lon] points / bounds whenever `fitKey` changes. */
export function FitTo({ points, fitKey, maxZoom = 15, padding = 40 }) {
  const map = useMap()
  useEffect(() => {
    const pts = points.filter((p) => p && Number.isFinite(p[0]) && Number.isFinite(p[1]))
    if (!pts.length) return
    if (pts.length === 1) map.setView(pts[0], Math.min(maxZoom, 14))
    else map.fitBounds(L.latLngBounds(pts), { padding: [padding, padding], maxZoom })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, map])
  return null
}

/** Make Leaflet re-measure when its container changes size (bottom sheet, dialog animations, responsive layout). */
export function ResizeWatcher() {
  const map = useMap()
  useEffect(() => {
    const el = map.getContainer()
    const ro = new ResizeObserver(() => map.invalidateSize())
    ro.observe(el)
    const t = setTimeout(() => map.invalidateSize(), 250)
    return () => { ro.disconnect(); clearTimeout(t) }
  }, [map])
  return null
}

const SVG = {
  depot: '<path d="M3 21V9l9-6 9 6v12h-6v-7H9v7z" fill="currentColor"/>',
  village: '<circle cx="12" cy="12" r="5" fill="currentColor"/>',
  job: '<path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" fill="currentColor"/>',
  warn: '<path d="M12 3 2 21h20zM11 10h2v5h-2zm0 6h2v2h-2z" fill="currentColor"/>',
}

export const TONES = {
  depot: '#D6A354', village: '#2F5E45', field: '#729B50',
  scheduled: '#1F6577', in_progress: '#2F6B3F', pending: '#B9852E', completed: '#7F887F', breakdown: '#B4432F',
}

/** Small HTML marker. kind: depot|village|job|warn; selected draws a gold ring. */
export function pinIcon({ kind, color, label, selected, size = 30 }) {
  const ring = selected ? 'box-shadow:0 0 0 3px #D6A354,0 2px 8px rgba(0,0,0,.35);' : 'box-shadow:0 1px 4px rgba(0,0,0,.35);'
  const inner = label != null
    ? `<span style="font:700 12px/1 Manrope,Inter,sans-serif;color:#fff">${label}</span>`
    : `<svg viewBox="0 0 24 24" width="${size * 0.62}" height="${size * 0.62}" style="color:#fff">${SVG[kind] || SVG.village}</svg>`
  const shape = kind === 'depot' ? 'border-radius:8px;' : 'border-radius:50%;'
  return L.divIcon({
    className: 'kf-pin',
    html: `<div style="width:${size}px;height:${size}px;${shape}background:${color};border:2px solid #fff;display:flex;align-items:center;justify-content:center;${ring}">${inner}</div>`,
    iconSize: [size, size], iconAnchor: [size / 2, size / 2],
  })
}

export const toLatLngs = (geometry) => (geometry?.coordinates?.[0] || []).slice(0, -1).map(([lon, lat]) => [lat, lon])
export const toGeometry = (latlngs) => {
  const ring = latlngs.map(([lat, lon]) => [Number(lon.toFixed(7)), Number(lat.toFixed(7))])
  return { type: 'Polygon', coordinates: [[...ring, ring[0]]] }
}
