import { lazy, Suspense, useMemo, useState } from 'react'
import { Link, NavLink, Route, Routes } from 'react-router-dom'
import { api, timeAgo } from '../api.js'
import { CITIES, CITY_BY_ID, useCity } from '../city.jsx'
import { useLang } from '../i18n.jsx'
import { usePoll } from '../components/common.jsx'
import { Alert, EmptyState, ErrorState, Skeleton, useConfirm, useToast } from '../components/ui.jsx'
import { IconDownload } from '../components/icons.jsx'

const ShelterMap = lazy(() => import('../components/ShelterMap.jsx'))
const pct = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`)
const nf = (n) => (n == null ? '–' : Number(n).toLocaleString('en-IN'))
const CATS = ['general', 'women', 'families', 'children', 'recovery', 'disabled', 'deaddiction']

function csv(rows, cols) {
  const esc = (v) => {
    const s = v == null ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [cols.map((c) => c[0]).join(','), ...rows.map((r) => cols.map((c) => esc(typeof c[1] === 'function' ? c[1](r) : r[c[1]])).join(','))].join('\n')
}
function download(name, text) {
  const url = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function Gov() {
  const ov = usePoll(() => api.authGet('/gov/overview'), 120000, [])
  return (
    <div>
      <nav className="tabs" aria-label="Government">
        <NavLink end to="/account/gov">Overview</NavLink>
        <NavLink to="/account/gov/shelters">Shelters</NavLink>
        <NavLink to="/account/gov/members">People &amp; roles</NavLink>
        <NavLink to="/account/gov/register">Register a shelter</NavLink>
      </nav>
      {ov.error && <ErrorState message={ov.error} onRetry={ov.reload} />}
      <Routes>
        <Route index element={ov.data ? <Overview d={ov.data} /> : !ov.error && <Skeleton lines={6} />} />
        <Route path="shelters" element={ov.data ? <ShelterTable d={ov.data} /> : !ov.error && <Skeleton lines={6} />} />
        <Route path="members" element={<Members />} />
        <Route path="register" element={<Register onDone={ov.reload} />} />
      </Routes>
    </div>
  )
}

function Overview({ d }) {
  const reported = d.cities.reduce((a, c) => a + c.reportedCapacity, 0)
  const occupied = d.cities.reduce((a, c) => a + c.occupied, 0)
  const capacity = d.cities.reduce((a, c) => a + c.capacity, 0)
  const stale = d.shelters.filter((s) => s.stale).length
  const req = d.requests
  const statusOrder = [['open', 'New'], ['triaged', 'Waiting for volunteer'], ['accepted', 'Volunteer on the way'], ['picked_up', 'With volunteer'], ['at_shelter', 'Reached a shelter']]
  const maxStatus = Math.max(1, ...statusOrder.map(([k]) => req.byStatus[k] || 0))

  function exportReport() {
    const lines = csv(d.cities, [['City', 'name'], ['Shelters', 'shelters'], ['Capacity', 'capacity'], ['Shelters reporting', 'reportedShelters'],
      ['People (latest count)', 'occupied'], ['Occupancy of reporting shelters', (c) => (c.reportedCapacity ? (c.occupied / c.reportedCapacity).toFixed(3) : '')],
      ['Overcrowded (>=95%)', 'overcrowded'], ['Stale counts (>48h)', 'stale'], ['Requests (7 days)', (c) => req.byCity[c.city] || 0]])
    download(`raat-basera-cities-${d.generatedAt.slice(0, 10)}.csv`, lines)
  }

  return (
    <div className="stack">
      <div className="row-between">
        <p className="muted small" style={{ margin: 0 }}>Generated {timeAgo(d.generatedAt)} from live data. Overcrowded = latest count at or above {Math.round(d.thresholds.overcrowdedAt * 100)}% of capacity. Stale = no count in {d.thresholds.staleAfterHours} h.</p>
        <button className="btn btn-secondary btn-sm" onClick={exportReport}><IconDownload />Download city report (CSV)</button>
      </div>
      <div className="grid grid-4">
        <div className="stat"><div className="stat-num">{nf(d.shelters.length)}</div><div className="stat-label">Registered shelters</div><div className="stat-note">{d.cities.length} cities</div></div>
        <div className="stat"><div className="stat-num">{nf(capacity)}</div><div className="stat-label">Beds of capacity</div><div className="stat-note">{nf(capacity - occupied)} free by latest counts</div></div>
        <div className="stat"><div className="stat-num">{reported ? pct(occupied / reported) : '–'}</div><div className="stat-label">Occupancy</div><div className="stat-note">{nf(occupied)} people in shelters that report</div></div>
        <div className="stat"><div className="stat-num" style={{ color: d.overcrowded.length ? 'var(--danger)' : undefined }}>{d.overcrowded.length}</div><div className="stat-label">Overcrowded shelters</div><div className="stat-note">{stale} with stale counts</div></div>
      </div>

      <GeoInsight d={d} />

      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <section className="card">
          <h3>Requests for help, last 7 days</h3>
          <p className="small muted">{req.total} total · {req.byKind.self || 0} asked for themselves · {req.byKind.other || 0} reported by others</p>
          {statusOrder.map(([k, label]) => (
            <div key={k} style={{ marginBottom: 10 }}>
              <div className="row-between small"><span>{label}</span><b className="num">{req.byStatus[k] || 0}</b></div>
              <div className="meter"><span style={{ width: `${((req.byStatus[k] || 0) / maxStatus) * 100}%`, background: k === 'at_shelter' ? 'var(--ok)' : 'var(--primary)' }} /></div>
            </div>
          ))}
        </section>
        <section className="card">
          <h3>Overcrowded right now</h3>
          {!d.overcrowded.length && <p className="muted">No shelter is at or above {Math.round(d.thresholds.overcrowdedAt * 100)}% by its latest count.</p>}
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {d.overcrowded.slice(0, 10).map((s) => (
              <li key={s.shelterId} className="row-between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
                <span><Link to={`/shelters/${s.shelterId}`}>{s.name}</Link><span className="muted small"> · {CITY_BY_ID[s.city]?.name}{s.stale ? ' · stale' : ''}</span></span>
                <span className="badge badge-danger num">{s.occupied}/{s.capacity} · {pct(s.occupancyRate)}</span>
              </li>
            ))}
          </ul>
          {d.overcrowded.length > 10 && <p className="small muted">+{d.overcrowded.length - 10} more in the Shelters tab.</p>}
        </section>
      </div>

      <section aria-labelledby="cities-h">
        <h3 id="cities-h">By city</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>City</th><th className="num">Shelters</th><th className="num">Capacity</th><th className="num">Reporting</th><th className="num">People</th><th className="num">Occupancy</th><th className="num">Overcrowded</th><th className="num">Stale</th><th className="num">Requests 7d</th></tr></thead>
            <tbody>
              {d.cities.map((c) => (
                <tr key={c.city}>
                  <td><b>{c.name}</b></td><td className="num">{nf(c.shelters)}</td><td className="num">{nf(c.capacity)}</td>
                  <td className="num">{c.reportedShelters}</td><td className="num">{nf(c.occupied)}</td>
                  <td className="num">{c.reportedCapacity ? pct(c.occupied / c.reportedCapacity) : '–'}</td>
                  <td className="num">{c.overcrowded}</td><td className="num">{c.stale}</td><td className="num">{req.byCity[c.city] || 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {d.cities.length < 3 && <p className="small muted" style={{ marginTop: 8 }}>Other cities have no registered shelters yet. Use “Register a shelter” to add verified ones.</p>}
      </section>
    </div>
  )
}

const BUCKETS = [
  ['Not reported', (r) => r == null],
  ['Under 50%', (r) => r != null && r < 0.5],
  ['50–75%', (r) => r != null && r >= 0.5 && r < 0.75],
  ['75–95%', (r) => r != null && r >= 0.75 && r < 0.95],
  ['95% or more', (r) => r != null && r >= 0.95],
]

/** Where the beds are, and how full shelters are, from each shelter's latest count. */
function GeoInsight({ d }) {
  const { city } = useCity()
  const cityId = d.cities.find((c) => c.city === city.id) ? city.id : d.cities[0]?.city
  const rows = d.shelters.filter((s) => s.city === cityId)
  const counts = BUCKETS.map(([label, test]) => [label, rows.filter((s) => test(s.occupancyRate)).length])
  const max = Math.max(1, ...counts.map((c) => c[1]))
  const center = CITY_BY_ID[cityId] || { lat: 28.6, lng: 77.2 }
  if (!rows.length) return null
  return (
    <section aria-labelledby="geo-h">
      <div className="section-head"><h3 id="geo-h">Occupancy across {CITY_BY_ID[cityId]?.name}</h3><span className="small muted">{rows.length} shelters · latest counts</span></div>
      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 2fr)', gap: 28 }}>
        <Suspense fallback={<div className="map-box skeleton" />}>
          <ShelterMap shelters={rows} fallbackCenter={[center.lat, center.lng]} className="map-box" />
        </Suspense>
        <div>
          <h4>How full are shelters?</h4>
          {counts.map(([label, n], i) => (
            <div key={label} className="hbar">
              <span>{label}</span>
              <span className="track" aria-hidden><span style={{ width: `${(n / max) * 100}%`, background: i === 0 ? 'var(--m-unk)' : i === 4 ? 'var(--danger)' : i === 3 ? 'var(--accent)' : 'var(--primary)' }} /></span>
              <span className="v">{n}</span>
            </div>
          ))}
          <p className="small muted" style={{ marginTop: 12 }}>Shelters at 95% or more are flagged as overcrowded. Counts are each shelter’s most recent report (DUSIB nightly report or shelter staff update), so they may be from different nights.</p>
        </div>
      </div>
      <style>{'@media (max-width: 900px) { [aria-labelledby="geo-h"] > .grid { grid-template-columns: 1fr !important; } }'}</style>
    </section>
  )
}

function ShelterTable({ d }) {
  const { t } = useLang()
  const { city } = useCity()
  const [cityF, setCityF] = useState(d.cities.find((c) => c.city === city.id) ? city.id : d.cities[0]?.city || '')
  const [q, setQ] = useState('')
  const [only, setOnly] = useState('')
  const [sort, setSort] = useState(['occupancyRate', -1])
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase()
    let r = d.shelters.filter((s) => (!cityF || s.city === cityF) && (!term || s.name.toLowerCase().includes(term) || (s.area || '').toLowerCase().includes(term)))
    if (only === 'over') r = r.filter((s) => s.occupancyRate != null && s.occupancyRate >= d.thresholds.overcrowdedAt)
    if (only === 'stale') r = r.filter((s) => s.stale)
    if (only === 'nopin') r = r.filter((s) => !s.hasLocation)
    const [k, dir] = sort
    return [...r].sort((a, b) => ((a[k] ?? -1) > (b[k] ?? -1) ? 1 : (a[k] ?? -1) < (b[k] ?? -1) ? -1 : 0) * dir)
  }, [d, cityF, q, only, sort])
  const th = (k, label, num) => (
    <th className={num ? 'num' : ''} aria-sort={sort[0] === k ? (sort[1] > 0 ? 'ascending' : 'descending') : 'none'}>
      <button onClick={() => setSort([k, sort[0] === k ? -sort[1] : -1])}>{label}{sort[0] === k ? (sort[1] > 0 ? ' ↑' : ' ↓') : ''}</button>
    </th>
  )
  function exportCsv() {
    download(`raat-basera-shelters-${cityF || 'all'}-${d.generatedAt.slice(0, 10)}.csv`, csv(rows, [
      ['Shelter ID', 'shelterId'], ['Name', 'name'], ['City', (s) => CITY_BY_ID[s.city]?.name || s.city], ['Area', 'area'], ['Category', 'category'],
      ['Capacity', 'capacity'], ['Latest count', 'occupied'], ['Free beds', 'freeBeds'], ['Occupancy', (s) => s.occupancyRate ?? ''],
      ['Count as of', 'occupancyAsOf'], ['Count source', 'occupancySource'], ['Stale', (s) => (s.stale ? 'yes' : 'no')], ['Has map pin', (s) => (s.hasLocation ? 'yes' : 'no')], ['Data source', 'sourceName']]))
  }
  return (
    <div className="stack">
      <div className="card card-tight">
        <div className="grid grid-4" style={{ alignItems: 'end' }}>
          <div className="field" style={{ margin: 0 }}><label htmlFor="g-city">City</label>
            <select id="g-city" value={cityF} onChange={(e) => setCityF(e.target.value)}>
              <option value="">All cities</option>
              {d.cities.map((c) => <option key={c.city} value={c.city}>{c.name} ({c.shelters})</option>)}
            </select></div>
          <div className="field" style={{ margin: 0 }}><label htmlFor="g-q">Search</label><input id="g-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or area" /></div>
          <div className="field" style={{ margin: 0 }}><label htmlFor="g-only">Show</label>
            <select id="g-only" value={only} onChange={(e) => setOnly(e.target.value)}>
              <option value="">All shelters</option><option value="over">Overcrowded only</option><option value="stale">Stale counts only</option><option value="nopin">Missing map pin</option>
            </select></div>
          <button className="btn btn-secondary" onClick={exportCsv}><IconDownload />Export {rows.length} rows (CSV)</button>
        </div>
      </div>
      {cityF && (
        <Suspense fallback={<div className="map-box skeleton" />}>
          <ShelterMap shelters={rows}
            fallbackCenter={[CITY_BY_ID[cityF]?.lat || 28.6, CITY_BY_ID[cityF]?.lng || 77.2]} className="map-box" />
        </Suspense>
      )}
      {!rows.length ? <EmptyState title="No shelters match" /> : (
        <div className="table-wrap" style={{ maxHeight: 560 }}>
          <table>
            <thead><tr>{th('name', 'Shelter')}{th('category', 'Type')}{th('capacity', 'Capacity', true)}{th('occupied', 'Count', true)}{th('occupancyRate', 'Occupancy', true)}{th('occupancyAsOf', 'As of')}</tr></thead>
            <tbody>
              {rows.slice(0, 500).map((s) => (
                <tr key={s.shelterId}>
                  <td><Link to={`/shelters/${s.shelterId}`}>{s.name}</Link><div className="small muted">{CITY_BY_ID[s.city]?.name}{s.area ? ` · ${s.area}` : ''}{!s.hasLocation ? ' · no pin' : ''}</div></td>
                  <td>{t(`cat_${s.category}`)}</td>
                  <td className="num">{s.capacity}</td>
                  <td className="num">{s.occupied ?? '–'}</td>
                  <td className="num">{s.occupancyRate != null ? <span className={`badge ${s.occupancyRate >= d.thresholds.overcrowdedAt ? 'badge-danger' : s.occupancyRate >= 0.75 ? 'badge-warn' : 'badge-ok'}`}>{pct(s.occupancyRate)}</span> : '–'}</td>
                  <td className="small">{s.occupancyAsOf ? timeAgo(s.occupancyAsOf) : '–'}{s.stale && s.occupancyAsOf ? <span className="badge badge-warn" style={{ marginLeft: 6 }}>stale</span> : ''}<div className="muted">{s.occupancySource === 'shelter_staff' ? 'staff' : s.occupancySource || ''}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 500 && <p className="small muted">Showing the first 500. Export CSV for all {rows.length}.</p>}
    </div>
  )
}

function Members() {
  const { t } = useLang()
  const toast = useToast()
  const confirm = useConfirm()
  const { data, error, loading, reload } = usePoll(() => api.authGet('/gov/members'), 0, [])
  const [q, setQ] = useState('')
  const members = (data?.members || []).filter((m) => !q.trim() || `${m.email} ${m.name}`.toLowerCase().includes(q.trim().toLowerCase()))
  const pending = members.filter((m) => m.roleRequest?.status === 'pending')

  async function act(m, action, role) {
    const verbs = { approve: 'Give', reject: 'Reject', revoke: 'Remove' }
    const ok = await confirm({
      title: `${verbs[action]} the ${t(`role_${role}`)} role ${action === 'reject' ? 'request from' : action === 'approve' ? 'to' : 'from'} ${m.email}?`,
      body: action === 'approve' ? (role === 'shelter_admin' ? 'They will be able to update beds and see requests for the requested shelter, including callers’ phone numbers.' : 'They will see live reports with locations and blurred photos of people in need.') : action === 'revoke' ? 'They lose access immediately.' : undefined,
      danger: action !== 'approve', confirmLabel: verbs[action],
    })
    if (!ok) return
    try {
      await api.authPost(`/gov/members/${m.userId}`, { action, role })
      toast('Done.')
      reload()
    } catch (e) {
      toast(e.message, 'err')
    }
  }

  return (
    <div className="stack">
      {error && <ErrorState message={error} onRetry={reload} />}
      {loading && !data && <Skeleton lines={4} />}
      {data && (
        <>
          <section>
            <h3>Waiting for approval ({pending.length})</h3>
            {!pending.length && <p className="muted">No pending requests.</p>}
            {pending.map((m) => (
              <div key={m.userId} className="req-card">
                <div className="row-between">
                  <div><b>{m.name || m.email}</b> <span className="muted small">{m.email}</span></div>
                  <span className="badge badge-warn">wants: {t(`role_${m.roleRequest.role}`)}</span>
                </div>
                {m.roleRequest.shelterId && <p className="small" style={{ margin: '6px 0 0' }}>Shelter: <Link to={`/shelters/${m.roleRequest.shelterId}`}>{m.roleRequest.shelterId}</Link></p>}
                <p className="small text-2" style={{ margin: '6px 0 0' }}>“{m.roleRequest.note}” · {timeAgo(m.roleRequest.requestedAt)}</p>
                <Alert kind="info"><p className="small">Verify who they are (call the number they gave, or check with the shelter agency) before approving.</p></Alert>
                <div className="card-actions">
                  <button className="btn btn-primary btn-sm" onClick={() => act(m, 'approve', m.roleRequest.role)}>Approve</button>
                  <button className="btn btn-secondary btn-sm" onClick={() => act(m, 'reject', m.roleRequest.role)}>Reject</button>
                </div>
              </div>
            ))}
          </section>
          <section>
            <div className="row-between"><h3 style={{ margin: 0 }}>Everyone ({data.members.length})</h3>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search email or name" aria-label="Search people" style={{ maxWidth: 280 }} /></div>
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table>
                <thead><tr><th>Person</th><th>Roles</th><th>Joined</th><th></th></tr></thead>
                <tbody>
                  {members.map((m) => (
                    <tr key={m.userId}>
                      <td><b>{m.name || '—'}</b><div className="small muted">{m.email}</div></td>
                      <td>{m.roles.map((r) => <span key={r} className="badge badge-outline" style={{ marginRight: 4 }}>{t(`role_${r}`)}</span>)}{m.shelterIds.length > 0 && <div className="small muted">{m.shelterIds.join(', ')}</div>}</td>
                      <td className="small">{m.createdAt ? timeAgo(m.createdAt) : ''}</td>
                      <td>{m.roles.filter((r) => r !== 'citizen').map((r) => <button key={r} className="btn btn-ghost btn-sm" onClick={() => act(m, 'revoke', r)}>Remove {t(`role_${r}`)}</button>)}
                        {!m.roles.includes('volunteer') && <button className="btn btn-ghost btn-sm" onClick={() => act(m, 'approve', 'volunteer')}>Make volunteer</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  )
}

function Register({ onDone }) {
  const { t } = useLang()
  const toast = useToast()
  const { city } = useCity()
  const blank = { city: city.id, name: '', category: 'general', capacity: '', area: '', phone: '', lat: '', lng: '' }
  const [f, setF] = useState(blank)
  const [errs, setErrs] = useState({})
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState(null)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    const er = {}
    if (f.name.trim().length < 3) er.name = 'Enter the shelter name'
    if (!(Number(f.capacity) >= 1)) er.capacity = 'Enter the number of beds'
    if (f.phone && !/^[6-9]\d{9}$/.test(f.phone.replace(/\D/g, '').slice(-10))) er.phone = '10-digit mobile number'
    if ((f.lat === '') !== (f.lng === '')) er.lat = 'Give both latitude and longitude, or neither'
    setErrs(er)
    if (Object.keys(er).length) return
    setBusy(true)
    try {
      const res = await api.authPost('/gov/shelters', { ...f, capacity: Number(f.capacity), lat: f.lat === '' ? undefined : Number(f.lat), lng: f.lng === '' ? undefined : Number(f.lng) })
      setCreated(res.shelter)
      setF(blank)
      toast('Shelter registered.')
      onDone?.()
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      setBusy(false)
    }
  }
  const fieldErr = (k) => errs[k] && <span className="field-error" id={`${k}-err`}>{errs[k]}</span>

  return (
    <div className="grid grid-2" style={{ alignItems: 'start' }}>
      <form className="card" onSubmit={submit} noValidate>
        <h3>Register a verified shelter</h3>
        <p className="small muted">For cities without a public data feed. Only add shelters you have verified. Bed counts start as “not reported” until the shelter’s admin updates them.</p>
        <div className="field"><label htmlFor="r-city">City</label>
          <select id="r-city" value={f.city} onChange={set('city')}>{[...CITIES].sort((a, b) => a.name.localeCompare(b.name)).map((c) => <option key={c.id} value={c.id}>{c.name}, {c.state}</option>)}</select></div>
        <div className="field"><label htmlFor="r-name">Shelter name</label><input id="r-name" value={f.name} onChange={set('name')} aria-invalid={!!errs.name} aria-describedby="name-err" />{fieldErr('name')}</div>
        <div className="grid grid-2">
          <div className="field"><label htmlFor="r-cat">Who it is for</label><select id="r-cat" value={f.category} onChange={set('category')}>{CATS.map((c) => <option key={c} value={c}>{t(`cat_${c}`)}</option>)}</select></div>
          <div className="field"><label htmlFor="r-cap">Beds (capacity)</label><input id="r-cap" type="number" min={1} value={f.capacity} onChange={set('capacity')} aria-invalid={!!errs.capacity} aria-describedby="capacity-err" />{fieldErr('capacity')}</div>
        </div>
        <div className="grid grid-2">
          <div className="field"><label htmlFor="r-area">Area</label><input id="r-area" value={f.area} onChange={set('area')} /></div>
          <div className="field"><label htmlFor="r-phone">Phone <span className="muted">({t('optional')})</span></label><input id="r-phone" type="tel" value={f.phone} onChange={set('phone')} aria-invalid={!!errs.phone} aria-describedby="phone-err" />{fieldErr('phone')}</div>
        </div>
        <div className="grid grid-2">
          <div className="field"><label htmlFor="r-lat">Latitude <span className="muted">({t('optional')})</span></label><input id="r-lat" inputMode="decimal" value={f.lat} onChange={set('lat')} aria-invalid={!!errs.lat} aria-describedby="lat-err" />{fieldErr('lat')}</div>
          <div className="field"><label htmlFor="r-lng">Longitude <span className="muted">({t('optional')})</span></label><input id="r-lng" inputMode="decimal" value={f.lng} onChange={set('lng')} /></div>
        </div>
        <button className="btn btn-primary" disabled={busy}>{busy ? t('saving') : 'Register shelter'}</button>
      </form>
      {created && (
        <Alert kind="ok">
          <p><b>{created.name}</b> is now listed in {CITY_BY_ID[created.city]?.name}.</p>
          <p className="small">Next: ask its caretaker to sign in and request the shelter admin role for it, then approve them under “People &amp; roles”.</p>
          <Link to={`/shelters/${created.shelterId}`}>Open public page</Link>
        </Alert>
      )}
    </div>
  )
}
