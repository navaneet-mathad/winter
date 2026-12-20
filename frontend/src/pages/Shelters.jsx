import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, hoursSince, inCity, timeAgo } from '../api.js'
import { distanceKm, useCity } from '../city.jsx'
import { useLang } from '../i18n.jsx'
import { BedMeter, bedState, CountNote, directionsUrl, usePoll } from '../components/common.jsx'
import { Alert, EmptyState, ErrorState, SkeletonList, useToast } from '../components/ui.jsx'
import { IconBed, IconHelp, IconLocate, IconPhone, IconRoute, IconSearch } from '../components/icons.jsx'
import { MapLegend } from '../components/MapLegend.jsx'

const ShelterMap = lazy(() => import('../components/ShelterMap.jsx'))
const CATS = ['general', 'women', 'families', 'children', 'recovery', 'disabled', 'deaddiction']
const PAGE = 40
const km = (d) => (d < 10 ? d.toFixed(1) : String(Math.round(d)))

function Avail({ s }) {
  const { t } = useLang()
  const st = bedState(s)
  if (st === 'unk') return <span className="avail unk"><span className="n">{t('legendUnknown')}</span></span>
  return (
    <span className={`avail ${st}`}>
      <span className="n">{s.freeBeds}</span>
      <span className="u">{st === 'full' ? t('fullLastNight') : t('freeBeds2').toLowerCase()}</span>
    </span>
  )
}

function InfoPanel({ s, onClose, cityName }) {
  const { t } = useLang()
  const ref = useRef(null)
  useEffect(() => { ref.current?.focus() }, [s.shelterId])
  const phone = s.phone || s.agencyPhone
  return (
    <aside className="info-panel" aria-label={s.name} tabIndex={-1} ref={ref}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <button className="info-close" onClick={onClose} aria-label={t('close')}>×</button>
      <div className="info-head">
        <div className="row" style={{ gap: 6 }}>
          <span className="badge badge-primary">{t(`cat_${s.category || 'general'}`)}</span>
          {s.shelterType && <span className="badge badge-outline">{s.shelterType}</span>}
        </div>
        <h2>{s.name}</h2>
        <div className="small muted">
          {[s.area, cityName].filter(Boolean).join(', ')}
          {s.dist != null && <> · {t('fromYou', { n: km(s.dist) })}</>}
        </div>
      </div>
      <div className="info-body">
        {s.freeBeds != null ? (
          <div className="info-figs">
            <div><div className="n" style={{ color: bedState(s) === 'full' ? 'var(--danger)' : 'var(--ok)' }}>{s.freeBeds}</div><div className="l">{t('freeBeds2')}</div></div>
            <div><div className="n">{s.occupied}</div><div className="l">{t('peopleCounted')}</div></div>
            <div><div className="n">{s.capacity}</div><div className="l">{t('capacity')}</div></div>
          </div>
        ) : (
          <Alert kind="info"><p className="small"><b>{t('notReported')}</b> · {t('capacity')}: {s.capacity}</p></Alert>
        )}
        <p className="small" style={{ margin: '0 0 6px' }}><CountNote s={s} /></p>
        {s.occupied != null && hoursSince(s.occupancyAsOf) > 48 && <p className="small warn-text">{t('staleWarn')}</p>}
        {s.lat == null && <p className="small muted">{t('noPin')}</p>}
        <dl className="kv" style={{ marginTop: 14 }}>
          <dt>{t('hours')}</dt><dd>{s.hours || <span className="muted">{t('hoursUnknown')}</span>}</dd>
          {s.agencyName && <><dt>{t('operator')}</dt><dd>{s.agencyName}</dd></>}
          {phone && <><dt>{t('contact')}</dt><dd><a href={`tel:${phone}`} className="num">{phone}</a></dd></>}
          {s.facilities?.length > 0 && <><dt>{t('facilities')}</dt><dd>{s.facilities.map((f) => t(`fac_${f}`)).join(', ')}</dd></>}
        </dl>
      </div>
      <div className="info-actions">
        <a className="btn btn-primary" href={directionsUrl(s, cityName)} target="_blank" rel="noreferrer"><IconRoute />{t('directions')}</a>
        {phone
          ? <a className="btn btn-secondary" href={`tel:${phone}`}><IconPhone />{t('callShelter')}</a>
          : <Link className="btn btn-secondary" to={`/shelters/${s.shelterId}`}>{t('viewDetails')}</Link>}
        {phone && <Link className="btn btn-ghost" style={{ gridColumn: '1 / -1' }} to={`/shelters/${s.shelterId}`}>{t('viewDetails')} →</Link>}
      </div>
    </aside>
  )
}

export default function Shelters() {
  const { t } = useLang()
  const toast = useToast()
  const { city, setCity } = useCity()
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') || '')
  const [place, setPlace] = useState(null)
  const [cat, setCat] = useState(params.get('category') || '')
  const [sort, setSort] = useState('beds')
  const [onlyBeds, setOnlyBeds] = useState(false)
  const [selected, setSelected] = useState(null)
  const [limit, setLimit] = useState(PAGE)
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [view, setView] = useState('list')
  const { data, error, loading, reload } = usePoll(() => api.get(inCity('/shelters', city)), 300000, [city.id])

  function useMyLocation() {
    setNotice('')
    if (!navigator.geolocation) return setNotice(t('locUnavailable'))
    setBusy('gps')
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const here = { name: t('youAreHere'), lat: p.coords.latitude, lng: p.coords.longitude, kind: 'gps' }
        setPlace(here); setSort('distance'); setBusy('')
        import('../city.jsx').then(({ nearestCity }) => setCity(nearestCity(here.lat, here.lng).id))
      },
      (err) => { setBusy(''); setNotice(err.code === 1 ? t('locDenied') : t('locUnavailable')) },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    )
  }

  async function runSearch(term) {
    if (!term) return
    setNotice(''); setBusy('search')
    try {
      const isPin = /^\d{6}$/.test(term)
      const res = await api.get(`/geocode?${isPin ? 'pin' : 'q'}=${encodeURIComponent(term)}`)
      const hit = res.results?.[0]
      if (!hit) { setNotice(t('searchNoResult', { q: term })); return }
      setPlace({ name: hit.name.split(',').slice(0, 2).join(','), lat: hit.lat, lng: hit.lng, kind: 'search' })
      setSort('distance')
      if (hit.city && hit.city !== city.id) setCity(hit.city)
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      setBusy('')
    }
  }

  useEffect(() => {
    if (params.get('near') === 'me') useMyLocation()
    else if (params.get('q')) runSearch(params.get('q').trim())
    if (params.get('near') || params.get('q')) { params.delete('near'); params.delete('q'); setParams(params, { replace: true }) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const all = data?.shelters || []
  const counts = useMemo(() => all.reduce((acc, s) => ((acc[s.category || 'general'] = (acc[s.category || 'general'] || 0) + 1), acc), {}), [all])
  const rows = useMemo(() => {
    let list = all.map((s) => ({ ...s, dist: place && s.lat != null ? distanceKm(place.lat, place.lng, s.lat, s.lng) : null }))
    if (cat) list = list.filter((s) => (s.category || 'general') === cat)
    if (onlyBeds) list = list.filter((s) => (s.freeBeds || 0) > 0)
    const by = {
      distance: (a, b) => (a.dist ?? 1e9) - (b.dist ?? 1e9),
      beds: (a, b) => (b.freeBeds ?? -1) - (a.freeBeds ?? -1) || a.name.localeCompare(b.name),
      name: (a, b) => a.name.localeCompare(b.name),
    }
    return list.sort(by[sort === 'distance' && !place ? 'beds' : sort])
  }, [all, cat, onlyBeds, sort, place])
  const current = rows.find((s) => s.shelterId === selected) || null
  const select = (id) => { setSelected(id); if (window.matchMedia('(max-width: 1020px)').matches) setView('map') }

  return (
    <div className="discover-page" data-view={view}>
      <div className="discover-side">
        <div className="discover-head">
          <div className="row-between" style={{ alignItems: 'baseline' }}>
            <h1>{t('findTitle')}</h1>
            <span className="small muted">{city.name}</span>
          </div>
          <form onSubmit={(e) => { e.preventDefault(); runSearch(q.trim()) }} role="search" style={{ marginTop: 10 }}>
            <label htmlFor="q" className="sr-only">{t('searchLabel')}</label>
            <div className="input-group">
              <input id="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('searchPlaceholder')} autoComplete="off" maxLength={80} />
              <button className="btn btn-primary" disabled={busy === 'search'} aria-label={t('search')}><IconSearch /></button>
            </div>
          </form>
          <div className="row" style={{ marginTop: 10, gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={useMyLocation} disabled={busy === 'gps'}>
              <IconLocate />{busy === 'gps' ? t('locating') : t('nearMe')}
            </button>
            <div className="seg view-toggle" role="group" aria-label={`${t('listView')} / ${t('mapView')}`}>
              <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>{t('listView')}</button>
              <button type="button" aria-pressed={view === 'map'} onClick={() => setView('map')}>{t('mapView')}</button>
            </div>
          </div>
          {place && (
            <p className="small" style={{ margin: '10px 0 0' }}>
              <b>{place.kind === 'gps' ? t('youAreHere') : t('showingNear', { place: place.name })}</b>{' '}
              <button type="button" className="btn btn-ghost btn-sm" style={{ minHeight: 28, padding: '0 6px' }} onClick={() => { setPlace(null); setSort('beds') }}>{t('clearPlace')}</button>
            </p>
          )}
          {notice && <p className="small warn-text" role="status" style={{ margin: '10px 0 0' }}>{notice}</p>}
        </div>

        <div className="discover-tools">
          <div className="filter-chips" role="group" aria-label={t('whoFor')}>
            <button className="fchip" aria-pressed={!cat} onClick={() => setCat('')}>{t('filterAll')} <span className="count">{all.length}</span></button>
            {CATS.filter((c) => counts[c]).map((c) => (
              <button key={c} className="fchip" aria-pressed={cat === c} onClick={() => setCat(cat === c ? '' : c)}>
                {t(`cat_${c}`)} <span className="count">{counts[c]}</span>
              </button>
            ))}
          </div>
          <div className="result-meta">
            <span aria-live="polite"><b className="num" style={{ color: 'var(--text)' }}>{data ? rows.length : '–'}</b> {data ? t('nResults', { n: '' }).trim() : ''}</span>
            <div className="row" style={{ gap: 10 }}>
              <label className="check small"><input type="checkbox" checked={onlyBeds} onChange={(e) => setOnlyBeds(e.target.checked)} />{t('onlyWithBeds')}</label>
              <label className="sr-only" htmlFor="sort">{t('sortBy')}</label>
              <select id="sort" value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="beds">{t('sortBeds')}</option>
                <option value="distance" disabled={!place}>{t('sortDistance')}</option>
                <option value="name">{t('sortName')}</option>
              </select>
            </div>
          </div>
        </div>

        <div className="discover-results">
          {error && <div style={{ padding: 18 }}><ErrorState message={error} onRetry={reload} /></div>}
          {loading && !data && <div style={{ padding: 18 }}><SkeletonList n={6} /></div>}
          {data && all.length === 0 && (
            <div style={{ padding: 18 }}>
              <EmptyState icon={IconBed} title={t('noSheltersCity', { city: city.name })}
                action={<Link className="btn btn-accent" to="/report"><IconHelp />{t('ctaReport')}</Link>}>
                {t('noSheltersCityHint', { city: city.name })}
              </EmptyState>
            </div>
          )}
          {data && all.length > 0 && rows.length === 0 && (
            <div style={{ padding: 18 }}><EmptyState title={t('noMatch')} action={<button className="btn btn-secondary" onClick={() => { setCat(''); setOnlyBeds(false) }}>{t('clearFilters')}</button>} /></div>
          )}
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {rows.slice(0, limit).map((s) => (
              <li key={s.shelterId}>
                <button type="button" className="result-row" aria-current={selected === s.shelterId} onClick={() => select(s.shelterId)}>
                  <h3>{s.name}</h3>
                  <Avail s={s} />
                  <span className="sub">
                    {t(`cat_${s.category || 'general'}`)}{s.area ? ` · ${s.area}` : ''}
                    {s.dist != null ? ` · ${t('kmAway', { n: km(s.dist) })}` : ''}{s.lat == null ? ` · ${t('noPin')}` : ''}
                  </span>
                  <span className="bar">
                    {s.freeBeds != null && <span className="small num text-2">{s.occupied}/{s.capacity}</span>}
                    {s.freeBeds == null && <span className="small text-2">{t('capacity')} <b className="num">{s.capacity}</b></span>}
                    <BedMeter s={s} />
                    <CountNote s={s} withSource={false} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {rows.length > limit && (
            <div style={{ padding: 16 }}><button className="btn btn-secondary btn-block" onClick={() => setLimit((n) => n + PAGE)}>{t('showMore', { n: Math.min(PAGE, rows.length - limit) })}</button></div>
          )}
          {data?.sync?.finishedAt && <p className="small muted" style={{ padding: '14px 22px' }}>{t('syncedAt', { when: timeAgo(data.sync.finishedAt) })} · DUSIB</p>}
        </div>
      </div>

      <div className="discover-map">
        <Suspense fallback={<div className="map-box skeleton" style={{ height: '100%' }} />}>
          <ShelterMap shelters={rows} fallbackCenter={[city.lat, city.lng]} className="map-box"
            center={place ? [place.lat, place.lng] : null} zoom={place ? 13 : null}
            me={place ? [place.lat, place.lng] : null} selectedId={selected} onSelect={select} popups={false} />
        </Suspense>
        {!current && <div className="map-overlay map-legend-box"><MapLegend /></div>}
        {current && <InfoPanel s={current} cityName={city.name} onClose={() => setSelected(null)} />}
      </div>
    </div>
  )
}
