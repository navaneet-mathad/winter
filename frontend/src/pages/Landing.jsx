import { lazy, Suspense, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, inCity, timeAgo } from '../api.js'
import { useCity } from '../city.jsx'
import { useLang } from '../i18n.jsx'
import { ColdWaveBanner, CountNote, usePoll } from '../components/common.jsx'
import { ErrorState, fmtDate } from '../components/ui.jsx'
import { MapLegend } from '../components/MapLegend.jsx'
import {
  IconArrow, IconCheck, IconDatabase, IconEyeOff, IconLocate, IconMic, IconPhone, IconPhoneSm, IconSearch, IconShield, IconSpark,
} from '../components/icons.jsx'

const ShelterMap = lazy(() => import('../components/ShelterMap.jsx'))
const nf = (n) => (n == null ? '–' : Number(n).toLocaleString('en-IN'))

function Hero() {
  const { t } = useLang()
  const { city } = useCity()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const { data, error, reload } = usePoll(() => api.get(inCity('/shelters', city)), 180000, [city.id])
  const shelters = data?.shelters || []
  const reporting = shelters.filter((s) => s.freeBeds != null)
  const free = reporting.reduce((a, s) => a + s.freeBeds, 0)

  function submit(e) {
    e.preventDefault()
    const term = q.trim()
    navigate(term ? `/shelters?q=${encodeURIComponent(term)}` : '/shelters')
  }

  return (
    <section className="hero" aria-labelledby="hero-h">
      <div className="hero-grid">
        <div className="hero-copy">
          <ColdWaveBanner />
          <div className="eyebrow">{t('heroEyebrow')}</div>
          <h1 id="hero-h">{t('heroTitleA')} <em>{t('heroTitleB')}</em></h1>
          <p className="lede">{t('heroLead')}</p>

          <form className="hero-search" role="search" onSubmit={submit}>
            <label htmlFor="hero-q" className="sr-only">{t('searchLabel')}</label>
            <input id="hero-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('heroSearchPh')} autoComplete="off" maxLength={80} />
            <button className="btn btn-primary"><IconSearch />{t('findShelters')}</button>
          </form>
          <div className="hero-actions">
            <Link to="/shelters?near=me" className="btn btn-secondary"><IconLocate />{t('nearMe')}</Link>
            <Link to="/shelters" className="btn btn-ghost">{t('seeAll')} <IconArrow /></Link>
          </div>

          {data && shelters.length > 0 && (
            <div className="tonight" aria-label={city.name}>
              <div><div className="n">{nf(shelters.length)}</div><div className="l">{t('tnListed')}</div></div>
              <div><div className="n">{nf(free)}</div><div className="l">{t('tnFree')}</div></div>
              <div><div className="n">{nf(reporting.reduce((a, x) => a + (x.occupied || 0), 0))}</div><div className="l">{t('tnOccupied')}</div></div>
            </div>
          )}
          {data && !shelters.length && <p className="small text-2" style={{ marginTop: 20 }}>{t('tnNone', { city: city.name })}</p>}
          {error && <div style={{ marginTop: 18 }}><ErrorState message={error} onRetry={reload} /></div>}

          <div className="hero-emergency">
            <div><b>{t('emergencyTitle')}</b><span className="small text-2">{t('emergencySub')}</span></div>
            <div className="row" style={{ gap: 8 }}>
              <a href="tel:112" className="btn btn-secondary btn-sm"><IconPhone />112</a>
              <Link to="/report" className="btn btn-accent btn-sm">{t('getHelpNow')}</Link>
            </div>
          </div>
        </div>

        <div className="hero-map">
          {data && shelters.length > 0 && <p className="sr-only">{t('tnReporting')}: {reporting.length}</p>}
          <Suspense fallback={<div className="map-box skeleton" style={{ height: '100%' }} />}>
            <ShelterMap shelters={shelters} fallbackCenter={[city.lat, city.lng]} className="map-box" />
          </Suspense>
          <div className="map-overlay map-source">
            {shelters.length ? (
              <><b>{t('mapSourceTitle')}</b><br />{t('mapSourceBody', { when: data?.sync?.finishedAt ? timeAgo(data.sync.finishedAt) : '–' })}</>
            ) : data ? <b>{t('mapNoData', { city: city.name })}</b> : null}
          </div>
          <div className="map-overlay map-legend-box"><MapLegend /></div>
        </div>
      </div>
    </section>
  )
}

function Nearby() {
  const { t } = useLang()
  const { city } = useCity()
  const { data } = usePoll(() => api.get(inCity('/shelters', city)), 300000, [city.id])
  const top = (data?.shelters || []).filter((s) => (s.freeBeds || 0) > 0).sort((a, b) => b.freeBeds - a.freeBeds).slice(0, 6)
  if (!data || !top.length) return null
  return (
    <section className="band" style={{ paddingBottom: 0 }} aria-labelledby="near-h">
      <div className="container">
        <div className="band-head">
          <div><div className="eyebrow">{city.name}</div><h2 id="near-h">{t('nearbyTitle')}</h2></div>
          <p>{t('nearbyLead')} <Link to="/shelters?near=me" className="link-arrow">{t('nearMe')} <IconArrow /></Link></p>
        </div>
        <div className="nearby">
          {top.map((s) => (
            <Link key={s.shelterId} to={`/shelters/${s.shelterId}`}>
              <div className="row-between" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                <div style={{ minWidth: 0 }}>
                  <h3>{s.name}</h3>
                  <div className="small muted">{t(`cat_${s.category || 'general'}`)}{s.area ? ` · ${s.area}` : ''}</div>
                </div>
                <div className="avail ok" style={{ textAlign: 'end' }}><span className="n" style={{ color: 'var(--ok)' }}>{s.freeBeds}</span><div className="small muted">{t('freeBeds2').toLowerCase()}</div></div>
              </div>
              <div className="small muted" style={{ marginTop: 8 }}><CountNote s={s} withSource={false} /></div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  )
}

function Volunteer() {
  const { t } = useLang()
  return (
    <section className="band" style={{ borderBottom: '1px solid var(--rule)' }} aria-labelledby="vol-h">
      <div className="container split-2">
        <div>
          <div className="eyebrow">{t('volEyebrow')}</div>
          <h2 id="vol-h">{t('volTitle')}</h2>
          <p className="lede">{t('volLead')}</p>
          <div className="row" style={{ marginTop: 18 }}>
            <Link to="/account/profile" className="btn btn-primary">{t('volCta')}</Link>
            <Link to="/risk" className="btn btn-ghost">{t('navRisk')} <IconArrow /></Link>
          </div>
        </div>
        <ul className="check-list">
          {[1, 2, 3, 4].map((i) => <li key={i}><IconCheck /><span>{t(`vol${i}`)}</span></li>)}
        </ul>
      </div>
    </section>
  )
}

function Figures({ ov }) {
  const { t } = useLang()
  const { data, error, reload } = ov
  const nights = usePoll(() => api.get('/shelters?city=delhi'), 300000, [])
  const delhi = data?.cities?.find((c) => c.city === 'delhi')
  const nightList = useMemo(() => (nights.data?.shelters || []).map((s) => s.occupancyNight).filter(Boolean).sort(), [nights.data])
  const cells = data ? [
    { n: data.totals.shelters, l: t('stShelters'), f: t('srcSource') + ': DUSIB' },
    { n: data.totals.capacity, l: t('stCapacity') },
    delhi && nightList.length ? { n: delhi.reportedOccupied, l: t('stLastNight'),
      f: t('stLastNightNote', { from: fmtDate(nightList[0]), to: fmtDate(nightList[nightList.length - 1]), n: delhi.reportedShelters, total: delhi.shelters }) } : null,
    { n: data.totals.reportsLast24h, l: t('stReports') },
    { n: data.totals.shelteredLast24h, l: t('stSheltered') },
    { n: data.totals.citiesCovered, l: t('stCities') },
  ].filter(Boolean) : []
  return (
    <section className="band" aria-labelledby="fig-h">
      <div className="container">
        <div className="band-head">
          <div><div className="eyebrow">Live data</div><h2 id="fig-h">{t('statsTitle')}</h2></div>
          <p>{t('statsLead')}</p>
        </div>
        {error && <ErrorState message={error} onRetry={reload} />}
        {!data && !error && <div className="figures">{[1, 2, 3].map((i) => <div key={i} className="figure"><div className="skeleton sk-title" /><div className="skeleton sk-line" /></div>)}</div>}
        {data && (
          <div className="figures">
            {cells.map((c) => (
              <div key={c.l} className="figure">
                <div className="n">{nf(c.n)}</div>
                <div className="l">{c.l}</div>
                {c.f && <div className="f">{c.f}</div>}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

function Trust({ ov }) {
  const { t } = useLang()
  const { data } = ov
  const delhi = data?.cities?.find((c) => c.city === 'delhi')
  return (
    <section className="band band-cream" aria-labelledby="trust-h">
      <div className="container">
        <div className="band-head">
          <div><div className="eyebrow">{t('trustEyebrow')}</div><h2 id="trust-h">{t('trustTitle')}</h2></div>
          <p>{t('faq4a')}</p>
        </div>
        <table className="source-table">
          <tbody>
            <tr><th scope="row">{t('srcSource')}</th><td>{t('srcSourceV')} · <a href="https://delhishelterboard.in/occupancy-report/" target="_blank" rel="noreferrer">delhishelterboard.in</a></td></tr>
            <tr><th scope="row">{t('srcUpdated')}</th><td>{data?.sync?.finishedAt ? timeAgo(data.sync.finishedAt) : '–'}{data?.sync?.sourceUpdatedAt ? ` · DUSIB report of ${fmtDate(data.sync.sourceUpdatedAt, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}</td></tr>
            <tr><th scope="row">{t('srcCoverage')}</th><td>{t('srcCoverageV', { n: delhi ? delhi.shelters : '–', c: data?.totals?.citiesCovered ?? '–' })}</td></tr>
            <tr><th scope="row">{t('srcIndep')}</th><td>{t('srcIndepV')}</td></tr>
            <tr><th scope="row">{t('srcPrivacy')}</th><td>{t('srcPrivacyV')}</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  )
}

const PRINCIPLES = [
  [IconDatabase, 'feat1T', 'feat1'], [IconMic, 'feat2T', 'feat2'], [IconEyeOff, 'feat3T', 'feat3'],
  [IconSpark, 'feat4T', 'feat4'], [IconPhoneSm, 'feat5T', 'feat5'], [IconShield, 'feat6T', 'feat6'],
]
const HELPLINES = [['112', 'h112'], ['14461', 'h14461'], ['181', 'h181'], ['1098', 'h1098'], ['14567', 'h14567']]

export default function Landing() {
  const { t } = useLang()
  const ov = usePoll(() => api.get('/overview'), 300000, [])
  return (
    <>
      <Hero />
      <Nearby />
      <Figures ov={ov} />

      <section className="band" style={{ paddingTop: 0 }} aria-labelledby="how-h">
        <div className="container">
          <div className="band-head">
            <div><div className="eyebrow">{t('hwTitle')}</div><h2 id="how-h">{t('hwLead')}</h2></div>
            <p>{t('whatNextBody')}</p>
          </div>
          <ol className="steps">
            {[1, 2, 3, 4].map((i) => (
              <li key={i} className="step-card"><h3>{t(`hw${i}T`)}</h3><p>{t(`hw${i}`)}</p></li>
            ))}
          </ol>
        </div>
      </section>

      <Trust ov={ov} />
      <Volunteer />

      <section className="band" aria-labelledby="pr-h">
        <div className="container">
          <div className="band-head">
            <div><div className="eyebrow">SHELTR</div><h2 id="pr-h">{t('principlesTitle')}</h2></div>
            <p>{t('principlesLead')}</p>
          </div>
          <div className="principles">
            {PRINCIPLES.map(([Icon, title, body]) => (
              <div key={title} className="principle"><Icon /><div><h3>{t(title)}</h3><p>{t(body)}</p></div></div>
            ))}
          </div>
        </div>
      </section>

      <section className="band band-dark" aria-labelledby="help-h">
        <div className="container">
          <div className="band-head">
            <div><div className="eyebrow">{t('helplineTitle')}</div><h2 id="help-h">{t('helpTitle')}</h2></div>
            <p>{t('helpLead')}</p>
          </div>
          <div className="helplines">
            {HELPLINES.map(([n, k]) => (
              <a key={n} className="helpline" href={`tel:${n}`}><b>{n}</b><span>{t(k)}</span></a>
            ))}
          </div>
          <div style={{ marginTop: 32 }}>
            <Link to="/report" className="btn btn-accent btn-lg">{t('ctaReport')} <IconArrow /></Link>
          </div>
        </div>
      </section>

      <section className="band" aria-labelledby="faq-h">
        <div className="container">
          <div className="band-head">
            <div><div className="eyebrow">FAQ</div><h2 id="faq-h">{t('faqTitle')}</h2></div>
            <p />
          </div>
          <div className="faq">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <details key={i}><summary>{t(`faq${i}q`)}</summary><p>{t(`faq${i}a`)}</p></details>
            ))}
          </div>
        </div>
      </section>
    </>
  )
}
