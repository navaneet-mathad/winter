import 'leaflet/dist/leaflet.css'
import { useState } from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import { CircleMarker, MapContainer, Popup, TileLayer } from 'react-leaflet'
import { api, inCity, timeAgo } from '../api.js'
import { distanceKm, useCity } from '../city.jsx'
import { ColdWaveBanner, ImpactCounter, TILE_ATTR, TILE_URL, URGENCY_COLORS, UrgencyBadge, usePoll } from '../components/common.jsx'
import { Dialog, EmptyState, ErrorState, SkeletonList, useToast } from '../components/ui.jsx'
import QrScanner from '../components/QrScanner.jsx'
import { BriefingCard, RiskLayers } from './RiskMap.jsx'

const STATUS_LABEL = {
  open: 'New · AI checking',
  triaged: 'Needs a volunteer',
  accepted: 'Volunteer on the way',
  picked_up: 'With volunteer',
  at_shelter: 'Safe at shelter',
}

/** Volunteer workspace (inside the signed-in dashboard). */
export default function Volunteer({ userId }) {
  return (
    <div>
      <nav className="tabs" aria-label="Volunteer">
        <NavLink end to="/account/volunteer">Live reports</NavLink>
        <NavLink to="/account/volunteer/tonight">Tonight&apos;s plan</NavLink>
        <NavLink to="/account/volunteer/history">My history</NavLink>
      </nav>
      <ColdWaveBanner />
      <Routes>
        <Route index element={<LiveReports userId={userId} />} />
        <Route path="tonight" element={<Tonight />} />
        <Route path="history" element={<History />} />
      </Routes>
    </div>
  )
}

// ---------------------------------------------------------------- live feed
function LiveReports({ userId }) {
  const { city } = useCity()
  const feed = usePoll(() => api.authGet(inCity('/reports', city)), 10000, [city.id])
  const shelters = usePoll(() => api.get(inCity('/shelters', city)), 30000, [city.id])
  const [checkinFor, setCheckinFor] = useState(null)
  const [busy, setBusy] = useState('')
  const toast = useToast()
  const [here, setHere] = useState(null)
  const [sortBy, setSortBy] = useState('urgency')
  const raw = feed.data?.reports || []
  const dist = (r) => (here && r.lat != null ? distanceKm(here[0], here[1], r.lat, r.lng) : null)
  const reports = [...raw].sort((a, b) => sortBy === 'distance' && here
    ? (dist(a) ?? 1e9) - (dist(b) ?? 1e9)
    : (b.urgency || 0) - (a.urgency || 0) || (b.createdAt || '').localeCompare(a.createdAt || ''))
  function useMyLocation() {
    if (!navigator.geolocation) { toast('Location is not available on this device', 'err'); return }
    navigator.geolocation.getCurrentPosition(
      (p) => { setHere([p.coords.latitude, p.coords.longitude]); setSortBy('distance') },
      () => toast('Location permission was not given. Sorting by urgency.', 'err'),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 })
  }
  const DONE = { accept: 'You accepted this rescue. Directions are on the card.', picked_up: 'Marked as picked up.', release: 'Released for another volunteer.' }

  async function act(reportId, action) {
    setBusy(reportId + action)
    try {
      await api.authPatch(`/reports/${reportId}`, { action })
      toast(DONE[action] || 'Updated')
      await feed.reload()
    } catch (e) {
      toast(e.message, 'err')
    } finally {
      setBusy('')
    }
  }

  return (
    <>
      <ImpactCounter />
      <div className="map-large">
        <MapContainer key={city.id} center={[city.lat, city.lng]} zoom={11} style={{ height: '100%' }}>
          <TileLayer url={TILE_URL} attribution={TILE_ATTR} />
          <RiskLayers shelters={shelters.data?.shelters} />
          {reports.filter((r) => r.status !== 'at_shelter').map((r) => (
            <CircleMarker
              key={r.reportId}
              center={[r.lat, r.lng]}
              radius={11}
              pathOptions={{ color: '#fff', weight: 2, fillColor: URGENCY_COLORS[r.urgency] || '#94a3b8', fillOpacity: 0.95 }}
            >
              <Popup>
                <b>Urgency {r.urgency || '?'}/5</b> · {STATUS_LABEL[r.status]}
                <br />
                {r.summary || r.note}
              </Popup>
            </CircleMarker>
          ))}
        </MapContainer>
      </div>

      <div className="row-between" style={{ margin: '14px 0' }}>
        <div className="seg" role="group" aria-label="Sort requests">
          <button type="button" aria-pressed={sortBy === 'urgency'} onClick={() => setSortBy('urgency')}>Most urgent</button>
          <button type="button" aria-pressed={sortBy === 'distance'} onClick={() => (here ? setSortBy('distance') : useMyLocation())}>Nearest to me</button>
        </div>
        <span className="small muted">Your location stays on this device and is only used to sort.</span>
      </div>
      {feed.error && <ErrorState message={feed.error} onRetry={feed.reload} />}
      {feed.loading && !feed.data && <SkeletonList n={3} />}
      {feed.data && reports.length === 0 && <EmptyState title={`No open reports in ${city.name} right now`}>New reports appear here within seconds. This page refreshes on its own.</EmptyState>}

      <div className="feed">
        {reports.map((r) => {
          const mine = r.volunteerId && r.volunteerId === userId
          return (
            <article key={r.reportId} className={`report-card status-${r.status}`}>
              <header>
                <UrgencyBadge value={r.urgency} />
                <span className="status">{STATUS_LABEL[r.status]}</span>
                <span className="muted small">{timeAgo(r.createdAt)}{dist(r) != null ? ` · ${dist(r).toFixed(1)} km away` : ''}</span>
              </header>
              {r.photoUrl && (
                <img src={r.photoUrl} alt="Reported person (faces blurred)" className="report-photo" loading="lazy" />
              )}
              {r.urgencyReason && (
                <p className="ai-line">
                  <span className="badge badge-ai">{r.triageSource === 'agent' ? 'AI' : 'Rules'}</span> {r.urgencyReason}
                </p>
              )}
              {r.summary && <p>{r.summary}</p>}
              {r.photoObservations && <p className="small muted">Photo: {r.photoObservations}</p>}
              {r.transcript && (
                <p className="small">
                  🎙 <i>“{r.transcript}”</i> <span className="muted">({r.transcriptLanguage})</span>
                </p>
              )}
              {r.note && r.note !== r.summary && <p className="small">📝 {r.note}</p>}
              {(r.kind === 'self' || r.phone) && (
                <p className="small">
                  {r.kind === 'self' && <span className="badge badge-info">Asked for themselves · {r.people || 1} {r.people > 1 ? 'people' : 'person'} · {r.need || 'general'}</span>}
                  {r.phone && <> <a href={`tel:${r.phone}`}>📞 {r.phone}</a></>}
                </p>
              )}
              {r.shelterResponse === 'accepted' && <p className="small success">Shelter confirmed a bed</p>}
              <p className="small muted">
                {r.temperatureC != null && <>🌡 {Number(r.temperatureC).toFixed(1)}°C · </>}
                {r.assignedShelterName && <>🏠 {r.assignedShelterName} ({r.assignedShelterDistanceKm} km)</>}
                {r.facesBlurred > 0 && <> · {r.facesBlurred} face(s) blurred</>}
              </p>
              {mine && ['accepted', 'picked_up'].includes(r.status) && (
                <p className="small" style={{ background: 'var(--cream)', padding: '8px 10px', borderRadius: 'var(--r)' }}>
                  <b>Contacts:</b>{' '}
                  <a href="tel:14461">Shelter coordinator (DUSIB) 14461</a> · <a href="tel:112">Emergency 112</a>
                </p>
              )}
              <div className="card-actions">
                <a className="btn btn-ghost" target="_blank" rel="noreferrer"
                   href={`https://www.google.com/maps/dir/?api=1&destination=${r.lat},${r.lng}`}>
                  Directions
                </a>
                {['open', 'triaged'].includes(r.status) && (
                  <button className="btn btn-primary" disabled={!!busy} onClick={() => act(r.reportId, 'accept')}>
                    I'll go
                  </button>
                )}
                {mine && r.status === 'accepted' && (
                  <>
                    <button className="btn btn-secondary" disabled={!!busy} onClick={() => act(r.reportId, 'picked_up')}>
                      Picked up
                    </button>
                    <button className="btn btn-ghost" disabled={!!busy} onClick={() => act(r.reportId, 'release')}>
                      Can't go
                    </button>
                  </>
                )}
                {mine && ['accepted', 'picked_up'].includes(r.status) && (
                  <button className="btn btn-primary" onClick={() => setCheckinFor(r)}>
                    Check in at shelter
                  </button>
                )}
                {['accepted', 'picked_up'].includes(r.status) && !mine && (
                  <span className="muted small">Another volunteer is handling this</span>
                )}
              </div>
            </article>
          )
        })}
      </div>

      {checkinFor && (
        <CheckinModal
          report={checkinFor}
          shelters={shelters.data?.shelters || []}
          onClose={() => setCheckinFor(null)}
          onDone={async () => {
            setCheckinFor(null)
            await Promise.all([feed.reload(), shelters.reload()])
          }}
        />
      )}
    </>
  )
}

function CheckinModal({ report, shelters, onClose, onDone }) {
  const [shelterId, setShelterId] = useState(report.assignedShelterId || '')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')

  async function send(payload) {
    setError('')
    try {
      const res = await api.authPatch(`/reports/${report.reportId}`, { action: 'checkin', ...payload })
      setOk(`Checked in at ${res.shelter}. Thank you!`)
      setTimeout(onDone, 1500)
    } catch (e) {
      setError(e.message)
    }
  }

  return (
    <Dialog title="Scan the QR code at the shelter door" onClose={onClose}
      actions={<button className="btn btn-secondary" onClick={onClose}>Close</button>}>
      {ok ? <p className="success" role="status">✅ {ok}</p> : (
        <>
          <QrScanner onScan={(qr) => send({ qr })} />
          <details>
            <summary style={{ cursor: 'pointer', fontWeight: 700, margin: '10px 0' }}>No camera? Enter the shelter code</summary>
            <div className="field">
              <label htmlFor="ck-shelter">Shelter</label>
              <select id="ck-shelter" value={shelterId} onChange={(e) => setShelterId(e.target.value)}>
                <option value="">Choose shelter…</option>
                {shelters.map((s) => (
                  <option key={s.shelterId} value={s.shelterId}>{s.name}{s.freeBeds != null ? ` (${s.freeBeds} free)` : ''}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ck-code">6-character code on the door poster</label>
              <input id="ck-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={6} autoComplete="off" />
            </div>
            <button className="btn btn-primary" onClick={() => send({ shelterId, code })} disabled={!shelterId || code.length < 6}>Check in</button>
          </details>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </Dialog>
  )
}

// ---------------------------------------------------------------- tonight's plan
function Tonight() {
  const { city } = useCity()
  const briefing = usePoll(() => api.get(inCity('/briefing', city)), 8000, [city.id])
  const shelters = usePoll(() => api.get(inCity('/shelters', city)), 60000, [city.id])
  const [state, setState] = useState('')

  async function run() {
    setState('running')
    try {
      await api.authPost('/briefing', { city: city.id })
      setState('started')
    } catch (e) {
      setState(e.message)
    }
  }

  return (
    <>
      <div className="row-between">
        <p className="muted small">Generated automatically every day at 6 PM. You can also run the agent now.</p>
        <button className="btn btn-secondary" onClick={run} disabled={state === 'running'}>
          ✨ Run briefing agent now
        </button>
      </div>
      {state === 'started' && <p className="muted small">Agent is working… the plan below refreshes on its own (about 30 s).</p>}
      {state && !['running', 'started'].includes(state) && <p className="error" role="alert">{state}</p>}
      <BriefingCard briefing={briefing.data?.city === city.id ? briefing.data : null} />
      <div className="map-large">
        <MapContainer key={city.id} center={[city.lat, city.lng]} zoom={11} style={{ height: '100%' }}>
          <TileLayer url={TILE_URL} attribution={TILE_ATTR} />
          <RiskLayers zones={briefing.data?.city === city.id ? briefing.data.zones : []} shelters={shelters.data?.shelters} />
        </MapContainer>
      </div>
    </>
  )
}


// ---------------------------------------------------------------- history
const OUTCOME = { at_shelter: ['Reached a shelter', 'badge-ok'], picked_up: ['With you', 'badge-info'], accepted: ['On the way', 'badge-info'], triaged: ['Released', 'badge'], open: ['Released', 'badge'] }

/** Requests this volunteer accepted in the last 30 days (no locations or notes are returned). */
function History() {
  const h = usePoll(() => api.authGet('/me/volunteering'), 60000, [])
  const items = h.data?.rescues || []
  const done = items.filter((x) => x.status === 'at_shelter').length
  return (
    <div className="stack" style={{ marginTop: 14 }}>
      {h.error && <ErrorState message={h.error} onRetry={h.reload} />}
      {h.loading && !h.data && <SkeletonList n={3} />}
      {h.data && (
        <>
          <div className="grid grid-3">
            <div className="stat"><div className="stat-num">{items.length}</div><div className="stat-label">Requests accepted</div><div className="stat-note">last 30 days</div></div>
            <div className="stat"><div className="stat-num" style={{ color: 'var(--ok)' }}>{done}</div><div className="stat-label">Reached a shelter</div></div>
            <div className="stat"><div className="stat-num">{items.length - done}</div><div className="stat-label">Still open or released</div></div>
          </div>
          {!items.length && <EmptyState title="No volunteering yet">Requests you accept from Live reports will be listed here.</EmptyState>}
          <ul className="history-list">
            {items.map((x) => {
              const [label, cls] = OUTCOME[x.status] || [x.status, 'badge']
              return (
                <li key={x.reportId} className="row-between">
                  <div>
                    <b>{x.assignedShelterName || 'Shelter not assigned'}</b>
                    <div className="small muted">{x.city ? `${x.city} · ` : ''}Accepted {timeAgo(x.acceptedAt || x.createdAt)}{x.urgency ? ` · urgency ${x.urgency}/5` : ''}</div>
                  </div>
                  <span className={`badge ${cls}`}>{label}</span>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </div>
  )
}
