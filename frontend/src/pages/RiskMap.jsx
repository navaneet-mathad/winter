import { Circle, CircleMarker, MapContainer, Popup, TileLayer, Tooltip } from 'react-leaflet'
import { api, inCity, timeAgo } from '../api.js'
import { useCity } from '../city.jsx'
import { RISK_COLORS, TILE_ATTR, TILE_URL, usePoll } from '../components/common.jsx'

export function BriefingCard({ briefing }) {
  if (!briefing?.headline) {
    return <div className="card muted">No briefing yet. It is generated every evening at 6 PM.</div>
  }
  return (
    <div className="card briefing">
      <div className="briefing-meta">
        <span className="badge badge-ai">{briefing.source === 'agent' ? 'AI briefing agent' : 'Rule-based plan'}</span>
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
      {shelters.map((s) => (
        <CircleMarker
          key={s.shelterId}
          center={[s.lat, s.lng]}
          radius={6}
          pathOptions={{ color: '#0f1729', weight: 2, fillColor: s.freeBeds > 0 ? '#38bdf8' : '#64748b', fillOpacity: 1 }}
        >
          <Tooltip>
            {s.name}: {s.freeBeds} free / {s.capacity}
          </Tooltip>
        </CircleMarker>
      ))}
    </>
  )
}

export default function RiskMap() {
  const { city } = useCity()
  const briefing = usePoll(() => api.get(inCity('/briefing', city)), 60000, [city.id])
  const shelters = usePoll(() => api.get(inCity('/shelters', city)), 60000, [city.id])
  const b = briefing.data?.city === city.id ? briefing.data : null
  return (
    <div>
      <h2>Tonight's risk map · {city.name}</h2>
      <p className="muted">
        Zones are scored from tonight's forecast low, where people were found in the last 7 days,
        and free shelter beds nearby. Blue dots are shelters.
        {b?.cityMinTempC != null && <> Coldest forecast tonight: <b>{Number(b.cityMinTempC).toFixed(1)}°C</b>.</>}
      </p>
      <div className="legend">
        {Object.entries(RISK_COLORS).map(([k, c]) => (
          <span key={k}><i style={{ background: c }} /> {k}</span>
        ))}
      </div>
      <div className="map-large">
        <MapContainer key={city.id} center={[city.lat, city.lng]} zoom={11}>
          <TileLayer url={TILE_URL} attribution={TILE_ATTR} />
          <RiskLayers zones={b?.zones} shelters={shelters.data?.shelters} />
        </MapContainer>
      </div>
      <BriefingCard briefing={b} />
    </div>
  )
}
