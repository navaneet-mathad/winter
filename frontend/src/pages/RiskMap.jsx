import 'leaflet/dist/leaflet.css'
import { Circle, CircleMarker, MapContainer, Popup, TileLayer, Tooltip } from 'react-leaflet'
import { api, inCity, timeAgo } from '../api.js'
import { useCity } from '../city.jsx'
import { RISK_COLORS, TILE_ATTR, TILE_URL, usePoll } from '../components/common.jsx'
import { useLang } from '../i18n.jsx'

export function BriefingCard({ briefing }) {
  const { t } = useLang()
  if (!briefing?.headline) {
    return <div className="card muted">{t('noBriefing')}</div>
  }
  return (
    <div className="card briefing">
      <div className="briefing-meta">
        <span className={briefing.source === 'agent' ? 'badge badge-ai' : 'badge badge-muted'}>{briefing.source === 'agent' ? 'AI briefing agent' : 'Rule-based plan'}</span>
        <span className="muted small">{timeAgo(briefing.generatedAt)}</span>
      </div>
      <h3>{briefing.headline}</h3>
      <p>{briefing.summary}</p>
      <ul className="actions">
        {(briefing.actions || []).map((a, i) => (
          <li key={i}>
            <b>{a.zone}</b>: {a.volunteers} volunteer{a.volunteers > 1 ? 's' : ''} by {a.by}
            <div className="muted small">{a.why}</div>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function RiskLayers({ zones = [], shelters = [] }) {
  return (
    <>
      {zones.map((z) => (
        <Circle
          key={z.zoneId}
          center={[z.lat, z.lng]}
          radius={2500}
          pathOptions={{ color: RISK_COLORS[z.riskLevel], fillColor: RISK_COLORS[z.riskLevel], fillOpacity: 0.28, weight: 1 }}
        >
          <Popup>
            <b>{z.name}</b>
            <br />
            Risk {z.riskScore}/100 ({z.riskLevel})
            <br />
            Tonight's low: {z.tonightMinC != null ? `${Number(z.tonightMinC).toFixed(1)}°C` : 'n/a'}
            <br />
            Reports (7 days): {z.reportsLast7Days} · Free beds within 3 km: {z.freeBedsNearby}
          </Popup>
        </Circle>
      ))}
      {shelters.filter((s) => s.lat != null).map((s) => (
        <CircleMarker
          key={s.shelterId}
          center={[s.lat, s.lng]}
          radius={6}
          pathOptions={{ color: '#fff', weight: 2, fillColor: s.freeBeds == null ? '#64748b' : s.freeBeds > 0 ? '#15803d' : '#b91c1c', fillOpacity: 1 }}
        >
          <Tooltip>
            {s.name}: {s.freeBeds == null ? 'beds not reported' : `${s.freeBeds} free / ${s.capacity}`}
          </Tooltip>
        </CircleMarker>
      ))}
    </>
  )
}

export default function RiskMap() {
  const { t } = useLang()
  const { city } = useCity()
  const briefing = usePoll(() => api.get(inCity('/briefing', city)), 60000, [city.id])
  const shelters = usePoll(() => api.get(inCity('/shelters', city)), 60000, [city.id])
  const b = briefing.data?.city === city.id ? briefing.data : null
  return (
    <div className="container page">
      <h1 style={{ fontSize: 'clamp(1.8rem, 3.4vw, 2.4rem)' }}>{t('riskTitle')} · {city.name}</h1>
      <p className="text-2">
        {t('riskIntro')}
        {b?.cityMinTempC != null && <> <b>{t('coldestTonight', { t: Number(b.cityMinTempC).toFixed(1) })}</b></>}
      </p>
      <div className="legend">
        {Object.entries(RISK_COLORS).map(([k, c]) => (
          <span key={k}><i style={{ background: c }} /> {t(k)}</span>
        ))}
      </div>
      <div className="map-large">
        <MapContainer key={city.id} center={[city.lat, city.lng]} zoom={11} style={{ height: '100%' }}>
          <TileLayer url={TILE_URL} attribution={TILE_ATTR} />
          <RiskLayers zones={b?.zones} shelters={shelters.data?.shelters} />
        </MapContainer>
      </div>
      <BriefingCard briefing={b} />
    </div>
  )
}
