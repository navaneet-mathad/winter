import { lazy, Suspense } from 'react'
import { Link } from 'react-router-dom'
import { api, inCity, timeAgo } from '../api.js'
import { useCity } from '../city.jsx'
import { useLang } from '../i18n.jsx'
import { ColdWaveBanner, CountNote, usePoll } from '../components/common.jsx'
import { ErrorState, fmtDate } from '../components/ui.jsx'
import {
  IconBed, IconCheck, IconDatabase, IconEyeOff, IconHelp, IconMic, IconPhone, IconPhoneSm, IconShield, IconSpark,
} from '../components/icons.jsx'

const ShelterMap = lazy(() => import('../components/ShelterMap.jsx'))
const nf = (n) => (n == null ? '–' : Number(n).toLocaleString('en-IN'))

function LivePanel() {
  const { t } = useLang()
  const { city } = useCity()
  const { data, error, loading, reload } = usePoll(() => api.get(inCity('/shelters', city)), 120000, [city.id])
  const shelters = data?.shelters || []
  const top = shelters.filter((s) => s.freeBeds != null).sort((a, b) => b.freeBeds - a.freeBeds).slice(0, 4)
  return (
    <aside className="hero-panel" aria-label={t('livePanelTitle')}>
      <div className="hero-panel-head">
        <div>
          <div className="row" style={{ gap: 8 }}><span className="live-dot" aria-hidden /><b>{t('livePanelTitle')}</b></div>
          <div className="muted small">{city.name}</div>
        </div>
        <Link to="/shelters" className="btn btn-ghost btn-sm">{t('seeAll')} →</Link>
      </div>
      <Suspense fallback={<div className="map-box skeleton" style={{ height: 250, borderRadius: 0 }} />}>
        <ShelterMap shelters={shelters} fallbackCenter={[city.lat, city.lng]} className="map-box" popups />
      </Suspense>
      {error && <div style={{ padding: 16 }}><ErrorState message={error} onRetry={reload} /></div>}
      {loading && !data && <div style={{ padding: 16 }}><div className="skeleton sk-line" /><div className="skeleton sk-line" /></div>}
      {data && !top.length && <p className="muted" style={{ padding: '14px 18px', margin: 0 }}>{t('livePanelEmpty', { city: city.name })}</p>}
      {top.length > 0 && (
        <ul className="mini-list">
          {top.map((s) => (
            <li key={s.shelterId}>
              <Link to={`/shelters/${s.shelterId}`}>
                <span>
                  <span style={{ fontWeight: 700 }}>{s.name}</span>
                  <span className="meta" style={{ display: 'block' }}><CountNote s={s} withSource={false} /></span>
                </span>
                <span className="badge badge-ok num">{t('bedsFree', { n: s.freeBeds })}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {data?.sync?.finishedAt && (
        <p className="muted small" style={{ padding: '0 18px 14px', margin: 0 }}>
          {t('dataFrom', { source: 'DUSIB', when: timeAgo(data.sync.finishedAt) })}
        </p>
      )}
    </aside>
  )
}

function Stats() {
  const { t } = useLang()
  const { data, error, reload } = usePoll(() => api.get('/overview'), 300000, [])
  const nights = usePoll(() => api.get('/shelters?city=delhi'), 300000, [])
  const delhi = data?.cities?.find((c) => c.city === 'delhi')
  const nightList = (nights.data?.shelters || []).map((s) => s.occupancyNight).filter(Boolean).sort()
  const cells = data ? [
    { n: data.totals.shelters, label: t('stShelters') },
    { n: data.totals.capacity, label: t('stCapacity') },
    delhi?.latestNight && nightList.length ? {
      n: delhi.reportedOccupied, label: t('stLastNight'),
      note: t('stLastNightNote', { from: fmtDate(nightList[0]), to: fmtDate(nightList[nightList.length - 1]), n: delhi.reportedShelters, total: delhi.shelters }),
    } : null,
    { n: data.totals.reportsLast24h, label: t('stReports') },
    { n: data.totals.shelteredLast24h, label: t('stSheltered') },
    { n: data.totals.citiesCovered, label: t('stCities') },
  ].filter(Boolean) : []
  return (
    <section className="band" aria-labelledby="stats-h">
      <div className="container">
        <div className="band-head">
          <div className="eyebrow">Live data</div>
          <h2 id="stats-h">{t('statsTitle')}</h2>
          <p>{t('statsLead')}</p>
        </div>
        {error && <ErrorState message={error} onRetry={reload} />}
        {!data && !error && <div className="grid grid-3">{[1, 2, 3].map((i) => <div key={i} className="skeleton sk-card" />)}</div>}
        {data && (
          <div className="grid grid-3">
            {cells.map((c) => (
              <div key={c.label} className="stat">
                <div className="stat-num">{nf(c.n)}</div>
                <div className="stat-label">{c.label}</div>
                {c.note && <div className="stat-note">{c.note}</div>}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

const FEATURES = [
  [IconDatabase, 'feat1T', 'feat1'], [IconMic, 'feat2T', 'feat2'], [IconEyeOff, 'feat3T', 'feat3'],
  [IconSpark, 'feat4T', 'feat4'], [IconPhoneSm, 'feat5T', 'feat5'], [IconShield, 'feat6T', 'feat6'],
]
const HELPLINES = [['112', 'h112'], ['14461', 'h14461'], ['181', 'h181'], ['1098', 'h1098'], ['14567', 'h14567']]

export default function Landing() {
  const { t } = useLang()
  return (
    <>
      <section className="hero">
        <div className="container">
          <ColdWaveBanner />
          <div className="hero-grid">
            <div>
              <div className="eyebrow">{t('heroEyebrow')}</div>
              <h1>{t('heroTitleA')} <em>{t('heroTitleB')}</em></h1>
              <p className="lead">{t('heroLead')}</p>
              <div className="hero-ctas">
                <Link to="/shelters?near=me" className="btn btn-primary btn-lg"><IconBed />{t('ctaFind')}</Link>
                <Link to="/report" className="btn btn-secondary btn-lg"><IconHelp />{t('ctaReport')}</Link>
              </div>
              <div className="trust-row">
                <span><IconCheck />{t('trustOfficial')}</span>
                <span><IconCheck />{t('trustNoLogin')}</span>
                <span><IconCheck />{t('trustFaces')}</span>
              </div>
            </div>
            <LivePanel />
          </div>
        </div>
      </section>

      <Stats />

      <section className="band band-alt" aria-labelledby="how-h">
        <div className="container">
          <div className="band-head">
            <div className="eyebrow">{t('hwTitle')}</div>
            <h2 id="how-h">{t('hwLead')}</h2>
          </div>
          <ol className="steps" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {[1, 2, 3, 4].map((i) => (
              <li key={i} className="step-card">
                <h3>{t(`hw${i}T`)}</h3>
                <p>{t(`hw${i}`)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="band" aria-labelledby="feat-h">
        <div className="container">
          <div className="band-head">
            <h2 id="feat-h">{t('featTitle')}</h2>
          </div>
          <div className="grid grid-3" style={{ gap: 28 }}>
            {FEATURES.map(([Icon, title, body]) => (
              <div key={title} className="feature">
                <span className="feature-icon"><Icon /></span>
                <div><h3>{t(title)}</h3><p>{t(body)}</p></div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="band" style={{ paddingTop: 0 }} aria-labelledby="help-h">
        <div className="container">
          <div className="help-band">
            <h2 id="help-h">{t('helpTitle')}</h2>
            <p className="text-2" style={{ maxWidth: '70ch' }}>{t('helpLead')}</p>
            <div className="helplines">
              {HELPLINES.map(([n, k]) => (
                <a key={n} className="helpline" href={`tel:${n}`}>
                  <IconPhone />
                  <span><b>{n}</b><span className="muted" style={{ display: 'block' }}>{t(k)}</span></span>
                </a>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="band band-alt" aria-labelledby="faq-h">
        <div className="container page-narrow" style={{ margin: '0 auto' }}>
          <h2 id="faq-h">{t('faqTitle')}</h2>
          <div className="faq">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <details key={i}>
                <summary>{t(`faq${i}q`)}</summary>
                <p>{t(`faq${i}a`)}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </>
  )
}
