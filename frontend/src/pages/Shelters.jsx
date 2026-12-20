import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, hoursSince, inCity, timeAgo } from '../api.js'
import { distanceKm, useCity } from '../city.jsx'
import { useLang } from '../i18n.jsx'
import { BedMeter, bedState, CountNote, directionsUrl, usePoll } from '../components/common.jsx'
import { Alert, Dialog, EmptyState, ErrorState, SkeletonList, useToast } from '../components/ui.jsx'
import { IconBed, IconHelp, IconList, IconLocate, IconPhone, IconRoute, IconSearch } from '../components/icons.jsx'
import { MapLegend } from '../components/MapLegend.jsx'
import { VerifiedTag } from '../components/VerifiedTag.jsx'
import { isDemo, setDemo } from '../demo.js'

const ShelterMap = lazy(() => import('../components/ShelterMap.jsx'))
const CATS = ['general', 'women', 'families', 'children', 'recovery', 'disabled', 'deaddiction']
const PAGE = 40
const km = (d) => (d < 10 ? d.toFixed(1) : String(Math.round(d)))

function useIsMobile() {
  const q = '(max-width: 1020px)'
  const [m, setM] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const mq = window.matchMedia(q)
    const on = () => setM(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return m
}

/** All search state in one place, shared by the desktop and mobile layouts. */
function useShelterSearch() {
  const { t } = useLang()
  const toast = useToast()
  const { city, setCity } = useCity()
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') || '')
  const [place, setPlace] = useState(null)
  const [cat, setCat] = useState(params.get('category') || '')
  const [fac, setFac] = useState('')
  const [sort, setSort] = useState('beds')
  const [onlyBeds, setOnlyBeds] = useState(false)
  const [selected, setSelected] = useState(null)
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const poll = usePoll(() => api.get(inCity('/shelters', city)), 300000, [city.id])

  const locate = useCallback(() => {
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
  }, [t, setCity])

  const search = useCallback(async (term) => {
    term = (term || '').trim()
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
  }, [t, toast, city.id, setCity])

  useEffect(() => {
    if (params.get('near') === 'me') locate()
    else if (params.get('q')) search(params.get('q'))
    if (params.get('near') || params.get('q')) { params.delete('near'); params.delete('q'); setParams(params, { replace: true }) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const all = useMemo(() => poll.data?.shelters || [], [poll.data])
  const counts = useMemo(() => all.reduce((acc, s) => ((acc[s.category || 'general'] = (acc[s.category || 'general'] || 0) + 1), acc), {}), [all])
  const facCounts = useMemo(() => {
    const c = {}
    all.forEach((s) => (s.facilities || []).forEach((f) => { c[f] = (c[f] || 0) + 1 }))
    return c
  }, [all])
  const rows = useMemo(() => {
    let list = all.map((s) => ({ ...s, dist: place && s.lat != null ? distanceKm(place.lat, place.lng, s.lat, s.lng) : null }))
    if (cat) list = list.filter((s) => (s.category || 'general') === cat)
    if (fac) list = list.filter((s) => (s.facilities || []).includes(fac))
    if (onlyBeds) list = list.filter((s) => (s.freeBeds || 0) > 0)
    const by = {
      distance: (a, b) => (a.dist ?? 1e9) - (b.dist ?? 1e9),
      beds: (a, b) => (b.freeBeds ?? -1) - (a.freeBeds ?? -1) || a.name.localeCompare(b.name),
      updated: (a, b) => (b.occupancyAsOf || '').localeCompare(a.occupancyAsOf || ''),
      name: (a, b) => a.name.localeCompare(b.name),
    }
    return list.sort(by[sort === 'distance' && !place ? 'beds' : sort])
  }, [all, cat, fac, onlyBeds, sort, place])
  return {
    t, city, q, setQ, place, setPlace, cat, setCat, fac, setFac, sort, setSort, onlyBeds, setOnlyBeds,
    selected, setSelected, busy, notice, locate, search, all, counts, facCounts, rows, poll,
    current: rows.find((s) => s.shelterId === selected) || null,
    clearFilters: () => { setCat(''); setFac(''); setOnlyBeds(false) },
  }
}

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

function Filters({ S, compact = false }) {
  const { t } = S
  return (
    <>
      <div className="filter-chips" role="group" aria-label={t('whoFor')}>
        <button className="fchip" aria-pressed={!S.cat} onClick={() => S.setCat('')}>{t('filterAll')} <span className="count">{S.all.length}</span></button>
        {CATS.filter((c) => S.counts[c]).map((c) => (
          <button key={c} className="fchip" aria-pressed={S.cat === c} onClick={() => S.setCat(S.cat === c ? '' : c)}>
            {t(`cat_${c}`)} <span className="count">{S.counts[c]}</span>
          </button>
        ))}
      </div>
      {Object.keys(S.facCounts).length > 0 && (
        <div className="filter-chips" role="group" aria-label={t('facilities')}>
          {Object.keys(S.facCounts).sort().map((f) => (
            <button key={f} className="fchip" aria-pressed={S.fac === f} onClick={() => S.setFac(S.fac === f ? '' : f)}>
              {t(`fac_${f}`)} <span className="count">{S.facCounts[f]}</span>
            </button>
          ))}
        </div>
      )}
      <div className={compact ? 'stack' : 'result-meta'}>
        {!compact && <span aria-live="polite"><b className="num" style={{ color: 'var(--text)' }}>{S.poll.data ? S.rows.length : '–'}</b> {t('nResults', { n: '' }).trim()}</span>}
        <div className="row" style={{ gap: 10 }}>
          <label className="check small"><input type="checkbox" checked={S.onlyBeds} onChange={(e) => S.setOnlyBeds(e.target.checked)} />{t('onlyWithBeds')}</label>
          <label className="sr-only" htmlFor={compact ? 'sort-m' : 'sort'}>{t('sortBy')}</label>
          <select id={compact ? 'sort-m' : 'sort'} value={S.sort} onChange={(e) => S.setSort(e.target.value)}>
            <option value="beds">{t('sortBeds')}</option>
            <option value="distance" disabled={!S.place}>{t('sortDistance')}</option>
            <option value="updated">{t('sortUpdated')}</option>
            <option value="name">{t('sortName')}</option>
          </select>
        </div>
      </div>
    </>
  )
}

function SearchBox({ S, id }) {
  const { t } = S
  return (
    <form onSubmit={(e) => { e.preventDefault(); S.search(S.q) }} role="search">
      <label htmlFor={id} className="sr-only">{t('searchLabel')}</label>
      <div className="input-group">
        <input id={id} type="search" enterKeyHint="search" value={S.q} onChange={(e) => S.setQ(e.target.value)}
          placeholder={t('searchPlaceholder')} autoComplete="off" maxLength={80} />
        <button className="btn btn-primary" disabled={S.busy === 'search'} aria-label={t('search')}><IconSearch /></button>
      </div>
    </form>
  )
}

/** In a city with no real shelter data, offer the clearly-marked demo shelters right at the top. */
function DemoPrompt({ S }) {
  const { t, city } = S
  const realCount = (S.poll.data?.shelters || []).length
  if (isDemo() || city.id === 'delhi' || !S.poll.data || realCount > 0) return null
  return (
    <div className="demo-prompt">
      <div>
        <b>{t('demoPromptTitle', { city: city.name })}</b>
        <span>{t('demoExplain')}</span>
      </div>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDemo(true)}>{t('demoShowCity')}</button>
    </div>
  )
}

function PlaceNote({ S }) {
  const { t } = S
  return (
    <>
      {S.place && (
        <p className="small" style={{ margin: '8px 0 0' }}>
          <b>{S.place.kind === 'gps' ? t('youAreHere') : t('showingNear', { place: S.place.name })}</b>{' '}
          <button type="button" className="btn btn-ghost btn-sm" style={{ minHeight: 32, padding: '0 6px' }} onClick={() => { S.setPlace(null); S.setSort('beds') }}>{t('clearPlace')}</button>
        </p>
      )}
      {S.notice && <p className="small warn-text" role="status" style={{ margin: '8px 0 0' }}>{S.notice}</p>}
    </>
  )
}

function Empty({ S }) {
  const { t, city } = S
  if (S.poll.error) return <ErrorState message={S.poll.error} onRetry={S.poll.reload} />
  if (S.poll.loading && !S.poll.data) return <SkeletonList n={5} />
  if (S.poll.data && S.all.length === 0) {
    return (
      <EmptyState icon={IconBed} title={t('noSheltersCity', { city: city.name })}
        action={<Link className="btn btn-accent" to="/report"><IconHelp />{t('ctaReport')}</Link>}>
        {t('noSheltersCityHint', { city: city.name })}
      </EmptyState>
    )
  }
  if (S.poll.data && S.rows.length === 0) {
    return <EmptyState title={t('noMatch')} action={<button className="btn btn-secondary" onClick={S.clearFilters}>{t('clearFilters')}</button>} />
  }
  return null
}

/** The facts and actions for one shelter (desktop panel and mobile sheet). */
function ShelterFacts({ s, cityName }) {
  const { t } = useLang()
  const phone = s.phone || s.agencyPhone
  return (
    <>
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
      <dl className="kv" style={{ marginTop: 12 }}>
        <dt>{t('address')}</dt><dd>{[s.area, cityName].filter(Boolean).join(', ')}{s.lat == null ? ` · ${t('noPin')}` : ''}</dd>
        <dt>{t('hours')}</dt><dd>{s.hours || <span className="muted">{t('hoursUnknown')}</span>}</dd>
        {s.agencyName && <><dt>{t('operator')}</dt><dd>{s.agencyName}</dd></>}
        {phone && <><dt>{t('contact')}</dt><dd><a href={`tel:${phone}`} className="num">{phone}</a></dd></>}
        <dt>{t('facilities')}</dt><dd>{s.facilities?.length ? s.facilities.map((f) => t(`fac_${f}`)).join(', ') : <span className="muted">{t('notListed')}</span>}</dd>
      </dl>
    </>
  )
}

function Actions({ s, cityName, compact = false }) {
  const { t } = useLang()
  const phone = s.phone || s.agencyPhone
  return (
    <div className={compact ? 'card-acts' : 'info-actions'}>
      <a className="btn btn-primary" href={directionsUrl(s, cityName)} target="_blank" rel="noreferrer"><IconRoute />{t('directions')}</a>
      {phone
        ? <a className="btn btn-secondary" href={`tel:${phone}`}><IconPhone />{t('callShelter')}</a>
        : <Link className="btn btn-secondary" to={`/shelters/${s.shelterId}`}>{t('viewDetails')}</Link>}
      {phone && <Link className="btn btn-ghost" to={`/shelters/${s.shelterId}`}>{t('viewDetails')} →</Link>}
    </div>
  )
}

// ---------------------------------------------------------------- desktop: split view
function Desktop({ S }) {
  const { t, city } = S
  const [limit, setLimit] = useState(PAGE)
  const [collapsed, setCollapsed] = useState(false)
  const listRef = useRef(null)
  const panelRef = useRef(null)
  useEffect(() => {
    if (!S.selected) return
    const i = S.rows.findIndex((r) => r.shelterId === S.selected)
    if (i >= limit) setLimit(i + 1)
    requestAnimationFrame(() => listRef.current?.querySelector(`[data-id="${S.selected}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  }, [S.selected]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (S.current) panelRef.current?.focus() }, [S.current?.shelterId]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={`discover-page${collapsed ? ' is-collapsed' : ''}`}>
      <div className="discover-side" aria-hidden={collapsed}>
        <div className="discover-head">
          <div className="row-between" style={{ alignItems: 'baseline' }}>
            <h1>{t('findTitle')}</h1>
            <span className="small muted">{city.name}</span>
          </div>
          <div style={{ marginTop: 10 }}><SearchBox S={S} id="q" /></div>
          <div className="row" style={{ marginTop: 10, gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={S.locate} disabled={S.busy === 'gps'}>
              <IconLocate />{S.busy === 'gps' ? t('locating') : t('nearMe')}
            </button>
          </div>
          <PlaceNote S={S} />
          <DemoPrompt S={S} />
        </div>
        <div className="discover-tools"><Filters S={S} /></div>
        <div className="discover-results" ref={listRef}>
          <div style={{ padding: S.rows.length ? 0 : 18 }}><Empty S={S} /></div>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {S.rows.slice(0, limit).map((s) => (
              <li key={s.shelterId} data-id={s.shelterId}>
                <button type="button" className="result-row" aria-current={S.selected === s.shelterId} onClick={() => S.setSelected(s.shelterId)}>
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
          {S.rows.length > limit && (
            <div style={{ padding: 16 }}><button className="btn btn-secondary btn-block" onClick={() => setLimit((n) => n + PAGE)}>{t('showMore', { n: Math.min(PAGE, S.rows.length - limit) })}</button></div>
          )}
          {S.poll.data?.sync?.finishedAt && <p className="small muted" style={{ padding: '14px 22px' }}>{t('syncedAt', { when: timeAgo(S.poll.data.sync.finishedAt) })} · DUSIB</p>}
        </div>
      </div>

      <div className="discover-map">
        <button type="button" className="panel-toggle" onClick={() => setCollapsed((c) => !c)} aria-expanded={!collapsed}
          aria-label={collapsed ? t('showList') : t('hideList')}>
          {collapsed ? '›' : '‹'}<span>{collapsed ? t('showList') : t('hideList')}</span>
        </button>
        <Suspense fallback={<div className="map-box skeleton" style={{ height: '100%' }} />}>
          <ShelterMap shelters={S.rows} fallbackCenter={[city.lat, city.lng]} className="map-box"
            center={S.place ? [S.place.lat, S.place.lng] : null} zoom={S.place ? 13 : null}
            me={S.place ? [S.place.lat, S.place.lng] : null} selectedId={S.selected} onSelect={S.setSelected} popups={false}
            onLocate={S.locate} locating={S.busy === 'gps'} />
        </Suspense>
        {!S.current && <div className="map-overlay map-legend-box"><MapLegend /></div>}
        {S.current && (
          <aside className="info-panel" aria-label={S.current.name} tabIndex={-1} ref={panelRef}
            onKeyDown={(e) => e.key === 'Escape' && S.setSelected(null)}>
            <button className="info-close" onClick={() => S.setSelected(null)} aria-label={t('close')}>×</button>
            <div className="info-head">
              <div className="row" style={{ gap: 6 }}>
                <span className="badge badge-primary">{t(`cat_${S.current.category || 'general'}`)}</span>
                <VerifiedTag s={S.current} />
              </div>
              <h2>{S.current.name}</h2>
              <div className="small muted">{S.current.dist != null ? t('fromYou', { n: km(S.current.dist) }) : S.current.shelterType}</div>
            </div>
            <div className="info-body"><ShelterFacts s={S.current} cityName={city.name} /></div>
            <Actions s={S.current} cityName={city.name} />
          </aside>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- mobile: full map + sheet + cards
function Mobile({ S }) {
  const { t, city } = S
  const [sheet, setSheet] = useState('') // '' | 'list' | 'filters'
  const track = useRef(null)
  const fromScroll = useRef(false)
  const cards = S.rows.slice(0, 60)
  const ensure = S.selected && !cards.some((c) => c.shelterId === S.selected) && S.current ? [S.current, ...cards] : cards
  const activeFilters = (S.cat ? 1 : 0) + (S.fac ? 1 : 0) + (S.onlyBeds ? 1 : 0)

  // marker tapped (or list choice) -> bring its card into view
  useEffect(() => {
    if (!S.selected || fromScroll.current) { fromScroll.current = false; return }
    track.current?.querySelector(`[data-id="${S.selected}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' })
  }, [S.selected])

  // swiping the cards selects the card in the middle -> map follows
  useEffect(() => {
    const el = track.current
    if (!el) return undefined
    let timer
    const onScroll = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        const mid = el.getBoundingClientRect().left + el.clientWidth / 2
        let best = null; let bestD = 1e9
        el.querySelectorAll('[data-id]').forEach((c) => {
          const r = c.getBoundingClientRect()
          const d = Math.abs(r.left + r.width / 2 - mid)
          if (d < bestD) { bestD = d; best = c.dataset.id }
        })
        if (best && best !== S.selected) { fromScroll.current = true; S.setSelected(best) }
      }, 140)
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => { el.removeEventListener('scroll', onScroll); clearTimeout(timer) }
  }, [S.selected, S.setSelected, ensure.length]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="m-discover">
      <h1 className="sr-only">{t('findTitle')}</h1>
      <div className="m-map">
        <Suspense fallback={<div className="map-box skeleton" style={{ height: '100%' }} />}>
          <ShelterMap shelters={S.rows} fallbackCenter={[city.lat, city.lng]} className="map-box"
            center={S.place ? [S.place.lat, S.place.lng] : null} zoom={S.place ? 13 : null}
            me={S.place ? [S.place.lat, S.place.lng] : null} selectedId={S.selected} onSelect={S.setSelected} popups={false}
            onLocate={S.locate} locating={S.busy === 'gps'} />
        </Suspense>
      </div>

      <div className="m-search">
        <SearchBox S={S} id="q-m" />
        <div className="m-chips">
          <button type="button" className="fchip" onClick={S.locate} disabled={S.busy === 'gps'}><IconLocate width="16" height="16" />{S.busy === 'gps' ? t('locating') : t('nearMe')}</button>
          <button type="button" className="fchip" aria-pressed={activeFilters > 0} onClick={() => setSheet('filters')}>{t('filters')}{activeFilters ? ` · ${activeFilters}` : ''}</button>
          <button type="button" className="fchip" onClick={() => setSheet('list')}><IconList width="16" height="16" />{t('listView')} <span className="count">{S.rows.length}</span></button>
        </div>
        <PlaceNote S={S} />
        <DemoPrompt S={S} />
      </div>

      <div className="m-cards">
        {(S.poll.error || (S.poll.data && !S.rows.length)) && <div className="m-card m-card-empty"><Empty S={S} /></div>}
        {S.poll.loading && !S.poll.data && <div className="m-card"><div className="skeleton sk-line" /><div className="skeleton sk-line" /></div>}
        <div className="m-track" ref={track} role="list" aria-label={t('nResults', { n: S.rows.length })}>
          {ensure.map((s) => (
            <article key={s.shelterId} data-id={s.shelterId} role="listitem" className={`m-card${S.selected === s.shelterId ? ' is-sel' : ''}`}
              onClick={() => S.selected !== s.shelterId && S.setSelected(s.shelterId)}>
              <div className="m-card-top">
                <div style={{ minWidth: 0 }}>
                  <h2><Link to={`/shelters/${s.shelterId}`}>{s.name}</Link></h2>
                  <div className="sub">{t(`cat_${s.category || 'general'}`)}{s.area ? ` · ${s.area}` : ''}{s.dist != null ? ` · ${t('kmAway', { n: km(s.dist) })}` : ''}</div>
                </div>
                <Avail s={s} />
              </div>
              <div className="bar"><BedMeter s={s} /><CountNote s={s} withSource={false} /></div>
              <Actions s={s} cityName={city.name} compact />
            </article>
          ))}
        </div>
      </div>

      {sheet === 'filters' && (
        <Dialog title={t('filters')} onClose={() => setSheet('')} actions={<>
          <button className="btn btn-secondary" onClick={S.clearFilters}>{t('clearFilters')}</button>
          <button className="btn btn-primary" onClick={() => setSheet('')}>{t('showResults', { n: S.rows.length })}</button>
        </>}>
          <div className="stack"><Filters S={S} compact /></div>
        </Dialog>
      )}
      {sheet === 'list' && (
        <Dialog title={`${t('nResults', { n: S.rows.length })} · ${city.name}`} onClose={() => setSheet('')}>
          <ul className="m-list">
            {S.rows.slice(0, 200).map((s) => (
              <li key={s.shelterId}>
                <button type="button" className="result-row" onClick={() => { S.setSelected(s.shelterId); setSheet('') }}>
                  <h3>{s.name}</h3>
                  <Avail s={s} />
                  <span className="sub">{t(`cat_${s.category || 'general'}`)}{s.area ? ` · ${s.area}` : ''}{s.dist != null ? ` · ${t('kmAway', { n: km(s.dist) })}` : ''}</span>
                </button>
              </li>
            ))}
          </ul>
          {S.rows.length > 200 && <p className="small muted">{t('narrowSearch')}</p>}
        </Dialog>
      )}
    </div>
  )
}

export default function Shelters() {
  const S = useShelterSearch()
  const mobile = useIsMobile()
  return mobile ? <Mobile S={S} /> : <Desktop S={S} />
}
