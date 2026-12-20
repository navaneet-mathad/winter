import 'leaflet/dist/leaflet.css'
import { useEffect, useState } from 'react'
import { Circle, CircleMarker, MapContainer, Popup, TileLayer, Tooltip, useMap } from 'react-leaflet'
import { api, inCity, timeAgo } from '../api.js'
import { distanceKm, useCity } from '../city.jsx'
import { ColdWaveBanner, RISK_COLORS, TILE_ATTR, TILE_URL, usePoll } from '../components/common.jsx'
import { ErrorState, Skeleton } from '../components/ui.jsx'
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

const COVERAGE_KM = 3

function nearestKm(z, pinned) {
  let best = Infinity
  for (const s of pinned) best = Math.min(best, distanceKm(z.lat, z.lng, s.lat, s.lng))
  return best
}

/** Planning map: where shelters are, where coverage is thin, and where help is being asked for.
 *  Reported layers come straight from shelters and requests (counted per area, never per person);
 *  estimated layers are calculations and say so. */
export default function RiskMap() {
  const { t } = useLang()
  const { city } = useCity()
  const briefing = usePoll(() => api.get(inCity('/briefing', city)), 120000, [city.id])
  const shelters = usePoll(() => api.get(inCity('/shelters', city)), 120000, [city.id])
  const [layers, setLayers] = useState({ shelters: true, demand: true, gaps: true, risk: false })
  const [focus, setFocus] = useState(null)
  const b = briefing.data?.briefing
  const zones = b?.zones || []
  const all = shelters.data?.shelters || []
  const pinned = all.filter((s) => s.lat != null)
  const zoneStats = zones.map((z) => ({ ...z, nearestKm: pinned.length ? nearestKm(z, pinned) : Infinity }))
  const gaps = zoneStats.filter((z) => z.nearestKm > COVERAGE_KM)
  const ranked = [...zoneStats].sort((a, b2) => (b2.reportsLast7Days || 0) - (a.reportsLast7Days || 0) || (b2.riskScore || 0) - (a.riskScore || 0))
  const toggle = (k) => setLayers((l) => ({ ...l, [k]: !l[k] }))
  const maxDemand = Math.max(1, ...zones.map((z) => z.reportsLast7Days || 0))
  const LAYERS = [
    ['shelters', 'layerShelters', 'layerSheltersD', 'reported'],
    ['demand', 'layerDemand', 'layerDemandD', 'reported'],
    ['gaps', 'layerGaps', 'layerGapsD', 'estimated'],
    ['risk', 'layerRisk', 'layerRiskD', 'estimated'],
  ]

  return (
    <>
      <div className="container" style={{ paddingTop: 28, paddingBottom: 18 }}>
        <div className="eyebrow">{t('riskEyebrow')}</div>
        <div className="row-between" style={{ alignItems: 'flex-end' }}>
          <h1 className="page-title" style={{ margin: 0 }}>{t('riskTitle')} · {city.name}</h1>
          {b?.generatedAt && <span className="small muted">{t('riskUpdated', { when: timeAgo(b.generatedAt) })}</span>}
        </div>
        <p className="text-2" style={{ maxWidth: '75ch', margin: '8px 0 0' }}>{t('riskLead')}</p>
      </div>
      <ColdWaveBanner />
      <div className="risk-layout">
        <div style={{ position: 'relative', minWidth: 0 }}>
          <div className="map-box">
            <MapContainer key={city.id} center={[city.lat, city.lng]} zoom={11} scrollWheelZoom={false} style={{ height: '100%' }}>
              <TileLayer url={TILE_URL} attribution={TILE_ATTR} />
              <FlyTo focus={focus} />
              {layers.risk && zoneStats.map((z) => (
                <Circle key={`r${z.zoneId}`} center={[z.lat, z.lng]} radius={2500}
                  pathOptions={{ color: RISK_COLORS[z.riskLevel], fillColor: RISK_COLORS[z.riskLevel], fillOpacity: 0.18, weight: 1, dashArray: '4 4' }} />
              ))}
              {layers.gaps && gaps.map((z) => (
                <Circle key={`g${z.zoneId}`} center={[z.lat, z.lng]} radius={COVERAGE_KM * 1000}
                  pathOptions={{ color: '#9a6514', fill: false, weight: 2, dashArray: '6 6' }}>
                  <Tooltip>{z.name}: {t('gapTip', { km: Number.isFinite(z.nearestKm) ? z.nearestKm.toFixed(1) : '–' })}</Tooltip>
                </Circle>
              ))}
              {layers.demand && zoneStats.filter((z) => (z.reportsLast7Days || 0) > 0).map((z) => (
                <CircleMarker key={`d${z.zoneId}`} center={[z.lat, z.lng]} radius={8 + 18 * ((z.reportsLast7Days || 0) / maxDemand)}
                  pathOptions={{ color: '#fff', weight: 2, fillColor: '#e89b55', fillOpacity: 0.85 }}>
                  <Tooltip>{z.name}: {t('demandTip', { n: z.reportsLast7Days })}</Tooltip>
                </CircleMarker>
              ))}
              {layers.shelters && pinned.map((s) => (
                <CircleMarker key={s.shelterId} center={[s.lat, s.lng]} radius={5}
                  pathOptions={{ color: '#fff', weight: 1.5, fillColor: s.freeBeds == null ? '#69736d' : s.freeBeds > 0 ? '#27865b' : '#c7473a', fillOpacity: 1 }}>
                  <Tooltip>{s.name}: {s.freeBeds == null ? t('notReported') : t('bedsFree', { n: s.freeBeds })}</Tooltip>
                </CircleMarker>
              ))}
            </MapContainer>
          </div>
        </div>
        <aside className="risk-side" aria-label={t('riskLayers')}>
          <section>
            <h2 style={{ fontSize: '1.05rem', fontFamily: 'var(--font-body)' }}>{t('riskLayers')}</h2>
            {LAYERS.map(([k, label, desc, kind]) => (
              <label key={k} className="layer-toggle">
                <input type="checkbox" checked={layers[k]} onChange={() => toggle(k)} />
                <span>
                  <b>{t(label)}</b> <span className={kind === 'reported' ? 'tag-reported' : 'tag-estimated'}>{t(kind === 'reported' ? 'tagReported' : 'tagEstimated')}</span>
                  <span className="small muted" style={{ display: 'block' }}>{t(desc, { km: COVERAGE_KM })}</span>
                </span>
              </label>
            ))}
          </section>
          <section>
            <div className="grid grid-3" style={{ gap: 0 }}>
              <div><div className="stat-num" style={{ fontSize: '1.6rem' }}>{all.length}</div><div className="small muted">{t('tnListed')}</div></div>
              <div><div className="stat-num" style={{ fontSize: '1.6rem' }}>{zones.length ? gaps.length : '–'}</div><div className="small muted">{t('gapAreas')}</div></div>
              <div><div className="stat-num" style={{ fontSize: '1.6rem' }}>{zones.reduce((a, z) => a + (z.reportsLast7Days || 0), 0)}</div><div className="small muted">{t('requests7d')}</div></div>
            </div>
          </section>
          <section>
            <h2 style={{ fontSize: '1.05rem', fontFamily: 'var(--font-body)' }}>{t('areasTitle')}</h2>
            {briefing.error && <ErrorState message={briefing.error} onRetry={briefing.reload} />}
            {briefing.loading && !briefing.data && <Skeleton lines={4} />}
            {briefing.data && !zones.length && <p className="muted small">{t('noAreas')}</p>}
            {ranked.map((z) => (
              <button key={z.zoneId} type="button" className="zone-row" onClick={() => setFocus([z.lat, z.lng])}>
                <b>{z.name}</b>
                <span className="small" style={{ color: RISK_COLORS[z.riskLevel], fontWeight: 700 }}>{t(`risk_${z.riskLevel}`)}</span>
                <span className="small muted" style={{ gridColumn: '1 / -1' }}>
                  {t('zoneLine', { r: z.reportsLast7Days || 0, b: z.freeBedsNearby ?? '–', km: Number.isFinite(z.nearestKm) ? z.nearestKm.toFixed(1) : '–' })}
                  {z.tonightMinC != null ? ` · ${Number(z.tonightMinC).toFixed(1)}°C` : ''}
                </span>
              </button>
            ))}
          </section>
          {b && <section><BriefingCard briefing={b} /></section>}
          <section><p className="small muted" style={{ margin: 0 }}>{t('riskPrivacy')}</p></section>
        </aside>
      </div>
    </>
  )
}

function FlyTo({ focus }) {
  const map = useMap()
  useEffect(() => { if (focus) map.flyTo(focus, 13, { duration: 0.6 }) }, [focus, map])
  return null
}
