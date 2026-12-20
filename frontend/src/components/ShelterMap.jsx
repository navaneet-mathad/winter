import 'leaflet/dist/leaflet.css'
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet'
import { useLang } from '../i18n.jsx'
import { bedState, CountNote, directionsUrl, TILE_ATTR, TILE_URL } from './common.jsx'
import { meIcon, shelterIcon } from './mapkit.js'

function FitTo({ points, center, zoom, focus }) {
  const map = useMap()
  useEffect(() => {
    if (focus) { map.setView(focus, Math.max(map.getZoom(), 14), { animate: true }); return }
    if (center) { map.setView(center, zoom || 13); return }
    if (points.length > 1) map.fitBounds(points, { padding: [30, 30], maxZoom: 14 })
    else if (points.length === 1) map.setView(points[0], 14)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(points.slice(0, 50)), center?.[0], center?.[1], focus?.[0], focus?.[1]])
  return null
}

/** Map of shelters: markers show free beds, coloured by availability. */
export default function ShelterMap({ shelters = [], fallbackCenter, center, zoom, me, selectedId, onSelect, className = 'map-box', popups = true }) {
  const { t } = useLang()
  const pinned = shelters.filter((s) => s.lat != null)
  const points = pinned.map((s) => [s.lat, s.lng])
  const selected = pinned.find((s) => s.shelterId === selectedId)
  return (
    <div className={className}>
      <MapContainer center={center || fallbackCenter} zoom={zoom || 11} scrollWheelZoom={false} style={{ height: '100%' }}>
        <TileLayer url={TILE_URL} attribution={TILE_ATTR} />
        <FitTo points={points} center={center} zoom={zoom} focus={selected ? [selected.lat, selected.lng] : null} />
        {me && <Marker position={me} icon={meIcon} title={t('youAreHere')} />}
        {pinned.map((s) => (
          <Marker key={s.shelterId} position={[s.lat, s.lng]} icon={shelterIcon(s, s.shelterId === selectedId)}
            title={`${s.name}: ${s.freeBeds == null ? t('notReported') : t('bedsFree', { n: s.freeBeds })}`}
            eventHandlers={{ click: () => onSelect?.(s.shelterId) }}>
            {popups && (
              <Popup>
                <b>{s.name}</b>
                <div>{s.freeBeds == null ? t('notReported') : bedState(s) === 'full' ? t('fullLastNight') : `${t('bedsFree', { n: s.freeBeds })} · ${t('ofCapacity', { n: s.capacity })}`}</div>
                <div><CountNote s={s} withSource={false} /></div>
                <div style={{ display: 'flex', gap: 12, marginTop: 6 }}>
                  <Link to={`/shelters/${s.shelterId}`}>{t('viewDetails')}</Link>
                  <a href={directionsUrl(s)} target="_blank" rel="noreferrer">{t('directions')}</a>
                </div>
              </Popup>
            )}
          </Marker>
        ))}
      </MapContainer>
    </div>
  )
}

