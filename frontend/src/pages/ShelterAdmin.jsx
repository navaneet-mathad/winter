import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import QRCode from 'qrcode'
import { api, inCity, timeAgo } from '../api.js'
import { useAuth } from '../auth.jsx'
import { useCity } from '../city.jsx'
import { useLang } from '../i18n.jsx'
import { BedMeter, CountNote, UrgencyBadge, usePoll } from '../components/common.jsx'
import { Alert, Dialog, EmptyState, ErrorState, OccupancyBars, Skeleton, useConfirm, useToast } from '../components/ui.jsx'

const CATS = ['general', 'women', 'families', 'children', 'recovery', 'disabled', 'deaddiction']

/** Shelter admin dashboard. Government admins can open any shelter in the current city. */
export default function ShelterAdmin() {
  const { has, me } = useAuth()
  const { city } = useCity()
  const gov = has('gov_admin')
  const { data, error, loading, reload } = usePoll(() => api.authGet(gov ? inCity('/manage/shelters', city) : '/manage/shelters'), 0, [gov ? city.id : 'mine'])
  const [selected, setSelected] = useState('')
  const [filter, setFilter] = useState('')
  const shelters = data?.shelters || []
  useEffect(() => { if (!selected && shelters.length) setSelected(shelters[0].shelterId) }, [shelters, selected])
  const list = useMemo(() => {
    const t = filter.trim().toLowerCase()
    return shelters.filter((s) => !t || s.name.toLowerCase().includes(t) || (s.area || '').toLowerCase().includes(t))
  }, [shelters, filter])

  if (loading && !data) return <Skeleton lines={5} />
  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!shelters.length) {
    return <EmptyState title="No shelters to manage yet">{gov ? `No shelters are listed in ${city.name}. Register one from the Government tab.` : 'A government admin has not linked a shelter to your account yet.'}</EmptyState>
  }
  const current = shelters.find((s) => s.shelterId === selected) || shelters[0]
  return (
    <div className="stack">
      {(shelters.length > 1 || gov) && (
        <div className="card card-tight">
          <div className="grid grid-2" style={{ alignItems: 'end' }}>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="sa-filter">Find a shelter{gov ? ` in ${city.name} (${shelters.length})` : ''}</label>
              <input id="sa-filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Name or area" />
            </div>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="sa-pick">Shelter</label>
              <select id="sa-pick" value={current.shelterId} onChange={(e) => setSelected(e.target.value)}>
                {list.slice(0, 400).map((s) => <option key={s.shelterId} value={s.shelterId}>{s.name}{s.area ? ` — ${s.area}` : ''}</option>)}
              </select>
            </div>
          </div>
        </div>
      )}
      <ShelterPanel key={current.shelterId} shelter={current} facilitiesAll={data.facilities || []} gov={gov}
        onSaved={reload} adminName={me?.name || me?.email} />
    </div>
  )
}

function ShelterPanel({ shelter: s, facilitiesAll, gov, onSaved }) {
  const { t } = useLang()
  const toast = useToast()
  const confirm = useConfirm()
  const [occ, setOcc] = useState(s.occupied ?? '')
  const [busy, setBusy] = useState('')

  async function patch(body, msg) {
    setBusy(Object.keys(body)[0])
    try {
      await api.authPatch(`/manage/shelters/${s.shelterId}`, body)
      toast(msg)
      await onSaved()
      return true
    } catch (e) {
      toast(e.message, 'err')
      return false
    } finally {
      setBusy('')
    }
  }

  async function saveCount(e) {
    e.preventDefault()
    const n = Number(occ)
    if (!Number.isInteger(n) || n < 0) return toast('Enter the number of people staying tonight (0 or more).', 'err')
    if (n > s.capacity) {
      const ok = await confirm({ title: `${n} people is over capacity (${s.capacity})`, body: 'Save it anyway? The shelter will show as full and be flagged as overcrowded to government admins.', confirmLabel: 'Save anyway' })
      if (!ok) return
    }
    patch({ occupied: n }, `Saved: ${n} people tonight. ${Math.max(0, s.capacity - n)} beds now show as free.`)
  }

  return (
    <>
      <div className="dash-head" style={{ marginBottom: 0 }}>
        <div>
          <h2 style={{ fontSize: '1.4rem', marginBottom: 4 }}>{s.name}</h2>
          <p className="muted small" style={{ margin: 0 }}>{t(`cat_${s.category || 'general'}`)} · {s.area || ''} · <Link to={`/shelters/${s.shelterId}`}>Public page</Link></p>
        </div>
        <label className="check">
          <input type="checkbox" checked={s.acceptingNow !== false} disabled={busy === 'acceptingNow'}
            onChange={(e) => patch({ acceptingNow: e.target.checked }, e.target.checked ? 'Marked as accepting people.' : 'Marked as not accepting people right now.')} />
          <span><b>Accepting people now</b></span>
        </label>
      </div>

      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <form className="card" onSubmit={saveCount}>
          <h3>Tonight&apos;s count</h3>
          <p className="small muted">Update this whenever people arrive or leave. The public page shows it with the time you saved it.</p>
          <div className="row" style={{ alignItems: 'flex-end' }}>
            <div className="field" style={{ margin: 0, flex: 1, minWidth: 160 }}>
              <label htmlFor="occ">People staying tonight</label>
              <div className="input-group">
                <button type="button" className="btn btn-secondary" aria-label="One less" onClick={() => setOcc((v) => Math.max(0, Number(v || 0) - 1))}>−</button>
                <input id="occ" type="number" inputMode="numeric" min={0} value={occ} onChange={(e) => setOcc(e.target.value)} style={{ textAlign: 'center' }} />
                <button type="button" className="btn btn-secondary" aria-label="One more" onClick={() => setOcc((v) => Number(v || 0) + 1)}>+</button>
              </div>
            </div>
            <button className="btn btn-primary" disabled={busy === 'occupied' || occ === ''}>Save count</button>
          </div>
          <div className="beds"><span className="small">Capacity <b>{s.capacity}</b>{s.freeBeds != null && <> · <b>{s.freeBeds}</b> free</>}</span><BedMeter s={s} /></div>
          <p className="small" style={{ margin: '6px 0 0' }}><CountNote s={s} /></p>
          {s.lastCheckinAt && <p className="small muted" style={{ margin: '4px 0 0' }}>Last volunteer check-in {timeAgo(s.lastCheckinAt)}</p>}
        </form>
        <DoorQr s={s} />
      </div>

      <Requests shelterId={s.shelterId} />
      <Details s={s} facilitiesAll={facilitiesAll} gov={gov} patch={patch} busy={busy} />
      <History key={s.occupancyAsOf || "none"} shelterId={s.shelterId} capacity={s.capacity} />
    </>
  )
}

function DoorQr({ s }) {
  const [img, setImg] = useState('')
  useEffect(() => { QRCode.toDataURL(s.qr, { margin: 1, width: 360 }).then(setImg).catch(() => setImg('')) }, [s.qr])
  return (
    <div className="card">
      <h3>Door QR code</h3>
      <p className="small muted">Print this and stick it at the entrance. Volunteers scan it to confirm a safe arrival. Keep the code private.</p>
      <div className="row" style={{ alignItems: 'center' }}>
        <div className="qr-card" style={{ width: 200 }}>
          {img && <img src={img} alt={`Check-in QR code for ${s.name}`} />}
          <b className="small">{s.name}</b>
          <span className="small">Code: <span className="num">{s.checkinCode}</span></span>
        </div>
        <button className="btn btn-secondary no-print" onClick={() => window.print()}>Print</button>
      </div>
    </div>
  )
}

function Requests({ shelterId }) {
  const toast = useToast()
  const [decline, setDecline] = useState(null)
  const [reason, setReason] = useState('No free beds right now')
  const { data, error, loading, reload } = usePoll(() => api.authGet(`/manage/requests?shelterId=${encodeURIComponent(shelterId)}`), 20000, [shelterId])
  const rows = (data?.requests || []).filter((r) => r.assignedShelterId === shelterId || r.shelteredAtId === shelterId)
  const open = rows.filter((r) => r.status !== 'at_shelter')
  const arrived = rows.filter((r) => r.status === 'at_shelter')

  async function respond(r, decision, why) {
    try {
      const res = await api.authPost(`/manage/requests/${r.reportId}`, { decision, reason: why })
      toast(decision === 'accept' ? 'Bed confirmed. The person and volunteers can see it.' : res.reassignedTo ? `Sent on to ${res.reassignedTo.name}.` : 'Declined. No other shelter with free beds nearby; volunteers will decide.')
      setDecline(null)
      reload()
    } catch (e) {
      toast(e.message, 'err')
    }
  }

  return (
    <section className="card" aria-labelledby="req-h">
      <div className="row-between"><h3 id="req-h" style={{ margin: 0 }}>Incoming requests</h3><span className="muted small">Refreshes every 20 s</span></div>
      {error && <ErrorState message={error} onRetry={reload} />}
      {loading && !data && <Skeleton lines={2} />}
      {data && !open.length && <p className="muted" style={{ marginTop: 12 }}>No one is on the way to this shelter right now.</p>}
      <div style={{ marginTop: 12 }}>
        {open.map((r) => (
          <article key={r.reportId} className="req-card">
            <div className="row-between">
              <div className="row" style={{ gap: 8 }}>
                <UrgencyBadge value={r.urgency} />
                <span className="badge badge-outline">{r.kind === 'self' ? `Asked for themselves · ${r.people || 1}` : 'Reported by a passer-by'}</span>
                {r.shelterResponse === 'accepted' && <span className="badge badge-ok">Bed confirmed</span>}
              </div>
              <span className="muted small">{timeAgo(r.createdAt)}</span>
            </div>
            <p style={{ margin: '8px 0 4px' }}>{r.summary || r.note || 'No description'}</p>
            <p className="small muted" style={{ margin: 0 }}>
              {r.assignedShelterDistanceKm != null && <>{r.assignedShelterDistanceKm} km away · </>}
              {r.status === 'accepted' ? 'Volunteer on the way' : r.status === 'picked_up' ? 'With a volunteer' : 'Waiting for a volunteer'}
              {r.phone && <> · <a href={`tel:${r.phone}`}>{r.phone}</a></>}
            </p>
            {r.shelterResponse !== 'accepted' && (
              <div className="card-actions">
                <button className="btn btn-primary btn-sm" onClick={() => respond(r, 'accept')}>Confirm a bed</button>
                <button className="btn btn-secondary btn-sm" onClick={() => setDecline(r)}>Can&apos;t take them</button>
              </div>
            )}
          </article>
        ))}
      </div>
      {arrived.length > 0 && <p className="small muted" style={{ marginTop: 12 }}>{arrived.length} arrived through the app in the last 7 days.</p>}
      {decline && (
        <Dialog title="Send this request to another shelter?" onClose={() => setDecline(null)} actions={<>
          <button className="btn btn-secondary" onClick={() => setDecline(null)}>Cancel</button>
          <button className="btn btn-danger" onClick={() => respond(decline, 'decline', reason)}>Send to next shelter</button>
        </>}>
          <p className="text-2">The request moves to the nearest other shelter with free beds. This can&apos;t be undone.</p>
          <div className="field">
            <label htmlFor="dec-reason">Reason</label>
            <input id="dec-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
          </div>
        </Dialog>
      )}
    </section>
  )
}

function Details({ s, facilitiesAll, gov, patch, busy }) {
  const { t } = useLang()
  const [hours, setHours] = useState(s.hours || '')
  const [phone, setPhone] = useState(s.phone || '')
  const [notes, setNotes] = useState(s.notes || '')
  const [fac, setFac] = useState(new Set(s.facilities || []))
  const [capacity, setCapacity] = useState(s.capacity)
  const [category, setCategory] = useState(s.category || 'general')
  const [lat, setLat] = useState(s.lat ?? '')
  const [lng, setLng] = useState(s.lng ?? '')
  const phoneBad = phone && !/^[6-9]\d{9}$/.test(phone.replace(/\D/g, '').slice(-10))

  function save(e) {
    e.preventDefault()
    if (phoneBad) return
    const body = { hours, phone, notes, facilities: [...fac] }
    if (gov) {
      if (Number(capacity) !== s.capacity) body.capacity = Number(capacity)
      if (category !== (s.category || 'general')) body.category = category
      if (lat !== '' && lng !== '' && (Number(lat) !== s.lat || Number(lng) !== s.lng)) { body.lat = Number(lat); body.lng = Number(lng) }
    }
    patch(body, 'Shelter details saved.')
  }
  return (
    <form className="card" onSubmit={save} noValidate aria-labelledby="det-h">
      <h3 id="det-h">Shelter details</h3>
      <div className="grid grid-2">
        <div className="field">
          <label htmlFor="d-hours">Opening hours</label>
          <input id="d-hours" value={hours} onChange={(e) => setHours(e.target.value)} placeholder="e.g. 24 hours, or 6 pm – 8 am" maxLength={60} />
        </div>
        <div className="field">
          <label htmlFor="d-phone">Shelter phone</label>
          <input id="d-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} aria-invalid={!!phoneBad} aria-describedby="d-phone-h" />
          <span id="d-phone-h" className={phoneBad ? 'field-error' : 'hint'}>{phoneBad ? '10-digit mobile number' : 'Shown publicly so people can call before coming.'}</span>
        </div>
      </div>
      <fieldset style={{ border: 0, padding: 0, margin: '0 0 16px' }}>
        <legend className="label" style={{ marginBottom: 8 }}>Facilities</legend>
        <div className="grid grid-3" style={{ gap: 8 }}>
          {facilitiesAll.map((f) => (
            <label key={f} className="check"><input type="checkbox" checked={fac.has(f)} onChange={(e) => {
              const n = new Set(fac); e.target.checked ? n.add(f) : n.delete(f); setFac(n)
            }} />{t(`fac_${f}`)}</label>
          ))}
        </div>
      </fieldset>
      <div className="field">
        <label htmlFor="d-notes">Notes for visitors</label>
        <textarea id="d-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} rows={2} placeholder="e.g. Entry from the back gate after 10 pm" />
      </div>
      {gov && (
        <>
          <hr />
          <p className="small muted">Government admin only</p>
          <div className="grid grid-4">
            <div className="field"><label htmlFor="d-cap">Official capacity</label><input id="d-cap" type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} /></div>
            <div className="field"><label htmlFor="d-cat">Category</label><select id="d-cat" value={category} onChange={(e) => setCategory(e.target.value)}>{CATS.map((c) => <option key={c} value={c}>{t(`cat_${c}`)}</option>)}</select></div>
            <div className="field"><label htmlFor="d-lat">Latitude</label><input id="d-lat" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} /></div>
            <div className="field"><label htmlFor="d-lng">Longitude</label><input id="d-lng" inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} /></div>
          </div>
          {s.sourceName === 'DUSIB' && <Alert kind="info"><p className="small">Capacity normally comes from DUSIB. Changing it here keeps your value even when the DUSIB report says otherwise.</p></Alert>}
        </>
      )}
      <button className="btn btn-primary" disabled={!!busy}>{busy === 'hours' ? t('saving') : t('save')}</button>
    </form>
  )
}

function History({ shelterId, capacity }) {
  const { t } = useLang()
  const { data, error, loading, reload } = usePoll(() => api.authGet(`/manage/shelters?shelterId=${encodeURIComponent(shelterId)}&days=90`), 0, [shelterId])
  const h = data?.history || []
  const avg = h.length ? Math.round(h.reduce((a, x) => a + x.occupied, 0) / h.length) : null
  const peak = h.length ? Math.max(...h.map((x) => x.occupied)) : null
  const over = h.filter((x) => x.occupied > x.capacity).length
  return (
    <section className="card" aria-labelledby="hist-h2">
      <h3 id="hist-h2">Occupancy, last 90 days</h3>
      {error && <ErrorState message={error} onRetry={reload} />}
      {loading && !data && <Skeleton lines={2} />}
      {data && !h.length && <p className="muted">No history yet. Counts you save, and DUSIB nightly reports, build this chart.</p>}
      {h.length > 0 && (
        <>
          <div className="grid grid-3" style={{ marginBottom: 12 }}>
            <div><div className="stat-num" style={{ fontSize: '1.6rem' }}>{avg}</div><div className="small muted">Average per night ({h.length} nights)</div></div>
            <div><div className="stat-num" style={{ fontSize: '1.6rem' }}>{peak}</div><div className="small muted">Busiest night</div></div>
            <div><div className="stat-num" style={{ fontSize: '1.6rem', color: over ? 'var(--danger)' : undefined }}>{over}</div><div className="small muted">Nights over capacity</div></div>
          </div>
          <OccupancyBars history={h} capacity={capacity} labels={{ aria: 'Occupancy, last 90 days', dusib: t('legendDusib'), staff: t('legendStaff'), over: t('legendOver') }} />
        </>
      )}
    </section>
  )
}
