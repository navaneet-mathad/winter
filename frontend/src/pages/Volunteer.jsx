import { useEffect, useState } from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import { Authenticator } from '@aws-amplify/ui-react'
import '@aws-amplify/ui-react/styles.css'
import { CircleMarker, MapContainer, Popup, TileLayer } from 'react-leaflet'
import QRCode from 'qrcode'
import { api, DEMO, inCity, timeAgo } from '../api.js'
import { useCity } from '../city.jsx'
import { DEMO_USER } from '../demo.js'
import { ColdWaveBanner, ImpactCounter, TILE_ATTR, TILE_URL, URGENCY_COLORS, UrgencyBadge, usePoll } from '../components/common.jsx'
import QrScanner from '../components/QrScanner.jsx'
import { BriefingCard, RiskLayers } from './RiskMap.jsx'

const STATUS_LABEL = {
  open: 'New · AI checking',
  triaged: 'Needs a volunteer',
  accepted: 'Volunteer on the way',
  picked_up: 'With volunteer',
  at_shelter: 'Safe at shelter',
}

function DemoAuth({ children }) {
  return children({ signOut: () => (window.location.hash = '#/'), user: DEMO_USER })
}

export default function Volunteer() {
  const Auth = DEMO ? DemoAuth : Authenticator
  return (
    <Auth signUpAttributes={['email']}>
      {({ signOut, user }) => (
        <div>
          <div className="vol-head">
            <div>
              <h2>Volunteer dashboard</h2>
              <p className="muted small">Signed in as {user?.signInDetails?.loginId}</p>
            </div>
            <button className="btn btn-ghost" onClick={signOut}>Sign out</button>
          </div>
          <nav className="tabs">
            <NavLink end to="/volunteer">Live reports</NavLink>
            <NavLink to="/volunteer/tonight">Tonight's plan</NavLink>
            <NavLink to="/volunteer/qr">Shelter QR codes</NavLink>
          </nav>
          <ColdWaveBanner />
          <Routes>
            <Route index element={<LiveReports userId={user?.userId} />} />
            <Route path="tonight" element={<Tonight />} />
            <Route path="qr" element={<ShelterCodes />} />
          </Routes>
        </div>
      )}
    </Auth>
  )
}

// ---------------------------------------------------------------- live feed
function LiveReports({ userId }) {
  const { city } = useCity()
  const feed = usePoll(() => api.authGet(inCity('/reports', city)), 10000, [city.id])
  const shelters = usePoll(() => api.get(inCity('/shelters', city)), 30000, [city.id])
  const [checkinFor, setCheckinFor] = useState(null)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const reports = feed.data?.reports || []

  async function act(reportId, action) {
    setBusy(reportId + action)
    setMsg('')
    try {
      await api.authPatch(`/reports/${reportId}`, { action })
      await feed.reload()
    } catch (e) {
      setMsg(e.message)
    } finally {
      setBusy('')
    }
  }

  return (
    <>
      <ImpactCounter />
      <div className="map-large">
        <MapContainer key={city.id} center={[city.lat, city.lng]} zoom={11}>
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

      {feed.error && <p className="error">{feed.error}</p>}
      {msg && <p className="error">{msg}</p>}
      {feed.data && reports.length === 0 && <p className="card muted">No open reports in {city.name} right now. 🙏</p>}

      <div className="feed">
        {reports.map((r) => {
          const mine = r.volunteerId && r.volunteerId === userId
          return (
            <article key={r.reportId} className={`report-card status-${r.status}`}>
              <header>
                <UrgencyBadge value={r.urgency} />
                <span className="status">{STATUS_LABEL[r.status]}</span>
                <span className="muted small">{timeAgo(r.createdAt)}</span>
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
              <p className="small muted">
                {r.temperatureC != null && <>🌡 {Number(r.temperatureC).toFixed(1)}°C · </>}
                {r.assignedShelterName && <>🏠 {r.assignedShelterName} ({r.assignedShelterDistanceKm} km)</>}
                {r.facesBlurred > 0 && <> · {r.facesBlurred} face(s) blurred</>}
              </p>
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
                {r.status !== 'at_shelter' && r.volunteerEmail && !mine && (
                  <span className="muted small">Taken by {r.volunteerEmail}</span>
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
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Scan the QR code at the shelter door</h3>
        {ok ? (
          <p className="success">✅ {ok}</p>
        ) : (
          <>
            <QrScanner onScan={(qr) => send({ qr })} />
            <details>
              <summary>No camera? Enter the shelter code</summary>
              <select value={shelterId} onChange={(e) => setShelterId(e.target.value)}>
                <option value="">Choose shelter…</option>
                {shelters.map((s) => (
                  <option key={s.shelterId} value={s.shelterId}>
                    {s.name} ({s.freeBeds} free)
                  </option>
                ))}
              </select>
              <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="6-character code" maxLength={6} />
              <button className="btn btn-primary" onClick={() => send({ shelterId, code })} disabled={!shelterId || code.length < 6}>
                Check in
              </button>
            </details>
          </>
        )}
        {error && <p className="error">{error}</p>}
        <button className="btn btn-ghost" onClick={onClose}>Close</button>
      </div>
    </div>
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
      {state && !['running', 'started'].includes(state) && <p className="error">{state}</p>}
      <BriefingCard briefing={briefing.data?.city === city.id ? briefing.data : null} />
      <div className="map-large">
        <MapContainer key={city.id} center={[city.lat, city.lng]} zoom={11}>
          <TileLayer url={TILE_URL} attribution={TILE_ATTR} />
          <RiskLayers zones={briefing.data?.city === city.id ? briefing.data.zones : []} shelters={shelters.data?.shelters} />
        </MapContainer>
      </div>
    </>
  )
}

// ---------------------------------------------------------------- printable shelter QR codes
function ShelterCodes() {
  const { city } = useCity()
  const { data, error } = usePoll(() => api.authGet(inCity('/shelters/codes', city)), 0, [city.id])
  const [images, setImages] = useState({})

  useEffect(() => {
    if (!data) return
    Promise.all(data.shelters.map(async (s) => [s.shelterId, await QRCode.toDataURL(s.qr, { margin: 1, width: 220 })]))
      .then((pairs) => setImages(Object.fromEntries(pairs)))
  }, [data])

  return (
    <>
      <div className="row-between">
        <p className="muted small">{city.name}: print these and stick one at each shelter door. Volunteers scan it to confirm a safe drop-off.</p>
        <button className="btn btn-secondary" onClick={() => window.print()}>🖨 Print</button>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="qr-grid">
        {data?.shelters.map((s) => (
          <div key={s.shelterId} className="qr-card">
            {images[s.shelterId] && <img src={images[s.shelterId]} alt={`QR for ${s.name}`} />}
            <b>{s.name}</b>
            <span className="muted small">Code: {s.checkinCode} · {s.freeBeds}/{s.capacity} free</span>
          </div>
        ))}
      </div>
    </>
  )
}
