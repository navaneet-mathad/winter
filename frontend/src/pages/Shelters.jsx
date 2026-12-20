import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, inCity, timeAgo } from '../api.js'
import { distanceKm, useCity } from '../city.jsx'
import { useLang } from '../i18n.jsx'
import { BedMeter, bedState, CountNote, directionsUrl, usePoll } from '../components/common.jsx'
import { Alert, EmptyState, ErrorState, SkeletonList, useToast } from '../components/ui.jsx'
import { IconBed, IconHelp, IconLocate, IconPhone, IconRoute, IconSearch } from '../components/icons.jsx'
import { MapLegend } from '../components/MapLegend.jsx'

const ShelterMap = lazy(() => import('../components/ShelterMap.jsx'))
const CATS = ['general', 'women', 'families', 'children', 'recovery', 'disabled', 'deaddiction']
const PAGE = 40

export default function Shelters() {
  const { t } = useLang()
  const toast = useToast()
  const { city, setCity } = useCity()
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState('')
  const [place, setPlace] = useState(null) // {name, lat, lng, kind: 'gps'|'search'}
  const [cat, setCat] = useState(params.get('category') || '')
  const [sort, setSort] = useState('beds')
  const [onlyBeds, setOnlyBeds] = useState(false)
  const [selected, setSelected] = useState(null)
  const [limit, setLimit] = useState(PAGE)
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const { data, error, loading, reload } = usePoll(() => api.get(inCity('/shelters', city)), 300000, [city.id])

  function useMyLocation() {
    setNotice('')
    if (!navigator.geolocation) return setNotice(t('locUnavailable'))
    setBusy('gps')
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const here = { name: t('youAreHere'), lat: p.coords.latitude, lng: p.coords.longitude, kind: 'gps' }
        setPlace(here)
        setSort('distance')
        setBusy('')
        import('../city.jsx').then(({ nearestCity }) => setCity(nearestCity(here.lat, here.lng).id))
      },
      (err) => { setBusy(''); setNotice(err.code === 1 ? t('locDenied') : t('locUnavailable')) },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    )
  }

  useEffect(() => {
    if (params.get('near') === 'me') {
      useMyLocation()
      params.delete('near')
      setParams(params, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function search(e) {
    e.preventDefault()
    const term = q.trim()
    if (!term) return
    setNotice('')
    setBusy('search')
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

  const clear = () => { setCat(''); setOnlyBeds(false) }

  return (
    <div className="container page">
      <div className="row-between" style={{ alignItems: 'flex-end', marginBottom: 14 }}>
        <div>
          <h1 style={{ fontSize: 'clamp(1.8rem, 3.4vw, 2.4rem)' }}>{t('findTitle')} · {city.name}</h1>
          <p className="text-2" style={{ maxWidth: '70ch', marginBottom: 0 }}>{t('findLead')}</p>
        </div>
        {data?.sync?.finishedAt && <span className="badge badge-outline">{t('syncedAt', { when: timeAgo(data.sync.finishedAt) })}</span>}
      </div>

      <div className="discover">
        <div>
          <form className="search-panel" onSubmit={search} role="search">
            <label htmlFor="q" className="label">{t('searchLabel')}</label>
            <div className="input-group" style={{ marginTop: 6 }}>
              <input id="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('searchPlaceholder')} autoComplete="off" maxLength={80} />
              <button className="btn btn-primary" disabled={busy === 'search'} aria-label={t('search')}><IconSearch /></button>
            </div>
            <div className="row">
              <button type="button" className="btn btn-secondary btn-sm" onClick={useMyLocation} disabled={busy === 'gps'}>
                <IconLocate />{busy === 'gps' ? t('locating') : t('nearMe')}
              </button>
              {place && (
                <span className="badge badge-primary">
                  {place.kind === 'gps' ? t('youAreHere') : t('showingNear', { place: place.name })}
                  <button type="button" onClick={() => { setPlace(null); setSort('beds') }} aria-label={t('clearPlace')}
                    style={{ border: 0, background: 'none', color: 'inherit', cursor: 'pointer', padding: 0, marginLeft: 4 }}>×</button>
                </span>
              )}
            </div>
            {notice && <p className="small warn-text" role="status" style={{ margin: '10px 0 0' }}>{notice}</p>}
          </form>

          <div className="filter-chips" role="group" aria-label={t('whoFor')}>
            <button className="fchip" aria-pressed={!cat} onClick={() => setCat('')}>{t('filterAll')} <span className="count">{all.length}</span></button>
            {CATS.filter((c) => counts[c]).map((c) => (
              <button key={c} className="fchip" aria-pressed={cat === c} onClick={() => setCat(cat === c ? '' : c)}>
                {t(`cat_${c}`)} <span className="count">{counts[c]}</span>
              </button>
            ))}
          </div>

          <div className="result-meta">
            <span aria-live="polite">{data ? t('nResults', { n: rows.length }) : ''}</span>
            <div className="row" style={{ gap: 10 }}>
              <label className="check small"><input type="checkbox" checked={onlyBeds} onChange={(e) => setOnlyBeds(e.target.checked)} />{t('onlyWithBeds')}</label>
              <label className="sr-only" htmlFor="sort">{t('sortBy')}</label>
              <select id="sort" value={sort} onChange={(e) => setSort(e.target.value)} style={{ width: 'auto', minHeight: 38, padding: '6px 10px' }}>
                <option value="beds">{t('sortBeds')}</option>
                <option value="distance" disabled={!place}>{t('sortDistance')}</option>
                <option value="name">{t('sortName')}</option>
              </select>
            </div>
          </div>

          {error && <ErrorState message={error} onRetry={reload} />}
          {loading && !data && <SkeletonList n={5} />}
          {data && all.length === 0 && (
            <EmptyState icon={IconBed} title={t('noSheltersCity', { city: city.name })}
              action={<Link className="btn btn-primary" to="/report"><IconHelp />{t('ctaReport')}</Link>}>
              {t('noSheltersCityHint', { city: city.name })}
            </EmptyState>
          )}
          {data && all.length > 0 && rows.length === 0 && (
            <EmptyState title={t('noMatch')} action={<button className="btn btn-secondary" onClick={clear}>{t('clearFilters')}</button>} />
          )}

          <ul className="shelter-list" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {rows.slice(0, limit).map((s) => (
              <li key={s.shelterId}>
                <article className={`shelter-card${selected === s.shelterId ? ' is-active' : ''}`}
                  onMouseEnter={() => s.lat != null && setSelected(s.shelterId)}>
                  <div className="row-between" style={{ alignItems: 'flex-start' }}>
                    <div>
                      <h3><Link to={`/shelters/${s.shelterId}`} style={{ color: 'inherit', textDecoration: 'none' }}>{s.name}</Link></h3>
                      <div className="sub">
                        {t(`cat_${s.category || 'general'}`)}
                        {s.area ? ` · ${s.area}` : ''}
                        {s.dist != null ? ` · ${t('kmAway', { n: s.dist < 10 ? s.dist.toFixed(1) : Math.round(s.dist) })}` : ''}
                        {s.lat == null ? ` · ${t('noPin')}` : ''}
                      </div>
                    </div>
                    {s.freeBeds != null && (
                      <span className={`badge ${bedState(s) === 'full' ? 'badge-danger' : bedState(s) === 'mid' ? 'badge-warn' : 'badge-ok'}`}>
                        {bedState(s) === 'full' ? t('fullLastNight') : t('bedsFree', { n: s.freeBeds })}
                      </span>
                    )}
                  </div>
                  <div className="beds">
                    {s.freeBeds != null && <span className="small text-2 num">{s.occupied}/{s.capacity}</span>}
                    {s.freeBeds == null && <span className="small text-2">{t('capacity')}: <b className="num">{s.capacity}</b></span>}
                    <BedMeter s={s} />
                  </div>
                  <div className="row-between" style={{ marginTop: 8 }}>
                    <CountNote s={s} withSource={false} />
                    <div className="row" style={{ gap: 6 }}>
                      {(s.phone || s.agencyPhone) && (
                        <a className="btn btn-ghost btn-sm" href={`tel:${s.phone || s.agencyPhone}`} aria-label={`${t('callShelter')} ${s.name}`}><IconPhone /></a>
                      )}
                      <a className="btn btn-ghost btn-sm" href={directionsUrl(s, city.name)} target="_blank" rel="noreferrer" aria-label={`${t('directions')}: ${s.name}`}><IconRoute /></a>
                      <Link className="btn btn-secondary btn-sm" to={`/shelters/${s.shelterId}`}>{t('viewDetails')}</Link>
                    </div>
                  </div>
                </article>
              </li>
            ))}
          </ul>
          {rows.length > limit && (
            <button className="btn btn-secondary btn-block" style={{ marginTop: 12 }} onClick={() => setLimit((n) => n + PAGE)}>
              {t('showMore', { n: Math.min(PAGE, rows.length - limit) })}
            </button>
          )}
        </div>

        <div className="discover-map">
          <Suspense fallback={<div className="map-box tall skeleton" />}>
            <ShelterMap shelters={rows} fallbackCenter={[city.lat, city.lng]} className="map-box tall"
              center={place ? [place.lat, place.lng] : null} zoom={place ? 13 : null}
              me={place ? [place.lat, place.lng] : null} selectedId={selected} onSelect={setSelected} />
          </Suspense>
          <MapLegend />
          {all.some((s) => s.lat == null) && <Alert kind="info"><p className="small">{t('unpinnedNote', { n: all.filter((s) => s.lat == null).length })}</p></Alert>}
        </div>
      </div>
    </div>
  )
}
