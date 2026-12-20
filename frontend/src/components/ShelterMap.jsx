import 'leaflet/dist/leaflet.css'
import 'leaflet.markercluster/dist/MarkerCluster.css'
import { useEffect, useRef } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import L from 'leaflet'
import 'leaflet.markercluster'
import { MapContainer, Marker, TileLayer, useMap } from 'react-leaflet'
import { useLang } from '../i18n.jsx'
import { bedState, directionsUrl, TILE_ATTR, TILE_URL } from './common.jsx'
import { meIcon, shelterIcon } from './mapkit.js'

/** Cluster icon: how many shelters, and how many free beds they reported in total. */
function clusterIcon(cluster) {
  const kids = cluster.getAllChildMarkers()
  const beds = kids.reduce((a, m) => a + (m.options.freeBeds || 0), 0)
  const anyFree = kids.some((m) => (m.options.freeBeds || 0) > 0)
  const size = kids.length < 10 ? 50 : kids.length < 50 ? 56 : 62
  return L.divIcon({
    className: 'pin-icon',
    html: `<div role="img" aria-label="${kids.length} shelters, ${beds} free beds" class="cmark ${anyFree ? 'has' : 'none'}" style="width:${size}px;height:${size}px"><b>${kids.length}</b><span>${beds > 999 ? `${(beds / 1000).toFixed(1)}k` : beds} free</span></div>`,
    iconSize: [size, size],
  })
}

function Clusters({ shelters, selectedId, onSelect, popupHtml }) {
  const map = useMap()
  const group = useRef(null)
  const markers = useRef(new Map())
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect

  useEffect(() => {
    const g = L.markerClusterGroup({
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: true,
      maxClusterRadius: 48,
      disableClusteringAtZoom: 15,
      iconCreateFunction: clusterIcon,
      chunkedLoading: true,
    })
    group.current = g
    map.addLayer(g)
    return () => { map.removeLayer(g); markers.current.clear() }
  }, [map])

  useEffect(() => {
    const g = group.current
    if (!g) return
    g.clearLayers()
    markers.current.clear()
    const layers = []
    for (const s of shelters) {
      if (s.lat == null) continue
      const m = L.marker([s.lat, s.lng], {
        icon: shelterIcon(s, s.shelterId === selectedId),
        title: s.name,
        keyboard: true,
        freeBeds: s.freeBeds || 0,
        riseOnHover: true,
      })
      m.on('click', () => onSelectRef.current?.(s.shelterId))
      if (popupHtml) m.bindPopup(() => popupHtml(s))
      markers.current.set(s.shelterId, { m, s })
      layers.push(m)
    }
    g.addLayers(layers)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shelters])

  // selection: restyle, and make sure the marker is visible (opens its cluster if needed)
  const prevSel = useRef(null)
  useEffect(() => {
    const prev = markers.current.get(prevSel.current)
    if (prev) { prev.m.setIcon(shelterIcon(prev.s, false)); prev.m.setZIndexOffset(0) }
    const cur = markers.current.get(selectedId)
    if (cur) {
      cur.m.setIcon(shelterIcon(cur.s, true))
      cur.m.setZIndexOffset(1000)
      group.current.zoomToShowLayer(cur.m, () => map.panTo(cur.m.getLatLng(), { animate: true }))
    }
    prevSel.current = selectedId
  }, [selectedId, map])
  return null
}

function FitTo({ points, center, zoom }) {
  const map = useMap()
  const key = `${points.length}|${points[0] || ''}|${center || ''}`
  useEffect(() => {
    if (center) { map.setView(center, zoom || 13); return }
    if (points.length > 1) map.fitBounds(points, { padding: [30, 30], maxZoom: 14 })
    else if (points.length === 1) map.setView(points[0], 14)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return null
}

function InvalidateOnResize() {
  const map = useMap()
  useEffect(() => {
    const el = map.getContainer()
    const ro = new ResizeObserver(() => map.invalidateSize())
    ro.observe(el)
    return () => ro.disconnect()
  }, [map])
  return null
}

/** Shelter map: clustered markers labelled with free beds, coloured by availability. */
export default function ShelterMap({
  shelters = [], fallbackCenter, center, zoom, me, selectedId, onSelect, className = 'map-box', popups = true,
  onLocate, locating = false, children,
}) {
  const { t } = useLang()
  const pinned = shelters.filter((s) => s.lat != null)
  const points = pinned.map((s) => [s.lat, s.lng])
  const popupHtml = popups ? (s) => renderToStaticMarkup(
    <div>
      <b>{s.name}</b>
      <div>{s.freeBeds == null ? t('notReported') : bedState(s) === 'full' ? t('fullLastNight') : `${t('bedsFree', { n: s.freeBeds })} · ${t('ofCapacity', { n: s.capacity })}`}</div>
      <div style={{ display: 'flex', gap: 12, marginTop: 6 }}>
        <a href={`#/shelters/${s.shelterId}`}>{t('viewDetails')}</a>
        <a href={directionsUrl(s)} target="_blank" rel="noreferrer">{t('directions')}</a>
      </div>
    </div>,
  ) : null
  return (
    <div className={className} style={{ position: 'relative' }}>
      <MapContainer center={center || fallbackCenter} zoom={zoom || 11} scrollWheelZoom={false} style={{ height: '100%' }} tap>
        <TileLayer url={TILE_URL} attribution={TILE_ATTR} />
        <InvalidateOnResize />
        <FitTo points={points} center={center} zoom={zoom} />
        {me && <Marker position={me} icon={meIcon} title={t('youAreHere')} />}
        <Clusters shelters={shelters} selectedId={selectedId} onSelect={onSelect} popupHtml={popupHtml} />
      </MapContainer>
      {onLocate && (
        <button type="button" className="map-locate" onClick={onLocate} disabled={locating}
          aria-label={t('nearMe')} title={t('nearMe')}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></svg>
        </button>
      )}
      {children}
    </div>
  )
}
