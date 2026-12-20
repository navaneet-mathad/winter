import { lazy, Suspense } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, hoursSince } from '../api.js'
import { CITY_BY_ID } from '../city.jsx'
import { useLang } from '../i18n.jsx'
import { BedMeter, bedState, CountNote, directionsUrl, sourceLabel, usePoll } from '../components/common.jsx'
import { VerifiedTag } from '../components/VerifiedTag.jsx'
import { Alert, EmptyState, ErrorState, fmtDate, OccupancyBars, Skeleton } from '../components/ui.jsx'
import { IconExternal, IconHelp, IconPhone, IconRoute } from '../components/icons.jsx'

const ShelterMap = lazy(() => import('../components/ShelterMap.jsx'))

export default function ShelterDetail() {
  const { id } = useParams()
  const { t } = useLang()
  const { data, error, loading, reload } = usePoll(() => api.get(`/shelters/${encodeURIComponent(id)}`), 300000, [id])

  if (loading && !data) return <div className="container page"><Skeleton lines={6} /></div>
  if (error && /not found/i.test(error)) {
    return (
      <div className="container page page-narrow">
        <EmptyState title={t('notFound')} action={<Link className="btn btn-primary" to="/shelters">{t('navFind')}</Link>} />
      </div>
    )
  }
  if (error) return <div className="container page"><ErrorState message={error} onRetry={reload} /></div>

  const s = data.shelter
  const city = CITY_BY_ID[s.city]
  const phones = [s.phone && { n: s.phone, label: t('callShelter') }, s.agencyPhone && { n: s.agencyPhone, label: s.agencyName || t('operator') }, s.caretakerPhone && { n: s.caretakerPhone, label: t('caretaker') }].filter(Boolean)
  const stale = s.occupied != null && hoursSince(s.occupancyAsOf) > 48
  const st = bedState(s)

  const fallback = s.city === 'delhi' ? '14461' : null
  return (
    <div className="has-sticky">
      {s.isDemo && <div className="container" style={{ paddingTop: 16 }}><Alert kind="warn"><b>{t('demoTag')}</b> {t('demoDetail')}</Alert></div>}
      <div className="detail-hero">
        <div className="container">
          <nav aria-label="Breadcrumb" className="small" style={{ marginBottom: 14 }}>
            <Link to="/shelters">{t('navFind')}</Link> <span className="muted">/ {city?.name || s.city}</span>
          </nav>
          <div className="detail-head">
            <div>
              <div className="row" style={{ gap: 6, marginBottom: 10 }}>
                <span className="badge badge-primary">{t(`cat_${s.category || 'general'}`)}</span>
                {s.shelterType && <span className="badge badge-outline">{s.shelterType}</span>}
                {s.acceptingNow === true && <span className="badge badge-ok"><span className="dot" />{t('acceptingNow')}</span>}
                {s.acceptingNow === false && <span className="badge badge-danger">{t('notAccepting')}</span>}
                <VerifiedTag s={s} />
              </div>
              <h1 className="page-title" style={{ marginBottom: 6 }}>{s.name}</h1>
              <p className="text-2" style={{ margin: 0 }}>{[s.area, city?.name].filter(Boolean).join(', ')}</p>
            </div>
            <div className="row">
              <a className="btn btn-primary" href={directionsUrl(s, city?.name)} target="_blank" rel="noreferrer"><IconRoute />{t('getDirections')}</a>
              {phones[0] && <a className="btn btn-secondary" href={`tel:${phones[0].n}`}><IconPhone />{t('contactShelter')}</a>}
            </div>
          </div>
        </div>
      </div>

      <div className="container page">
        <div className="detail-grid">
          <div style={{ minWidth: 0 }}>
            <section className="block" aria-labelledby="beds-h">
              <h2 id="beds-h">{t('lastCount')}</h2>
              {s.occupied == null ? (
                <Alert kind="info"><p><b>{t('notReported')}</b></p><p className="small">{t('capacity')}: {s.capacity}. {t('hoursUnknown')}</p></Alert>
              ) : (
                <>
                  <div className="big-figs">
                    <div><div className="n" style={{ color: st === 'full' ? 'var(--danger)' : 'var(--ok)' }}>{s.freeBeds}</div><div className="l">{t('freeBeds2')}</div></div>
                    <div><div className="n">{s.occupied}</div><div className="l">{t('peopleCounted')}</div></div>
                    <div><div className="n">{s.capacity}</div><div className="l">{t('capacity')}</div></div>
                  </div>
                  <div className="beds"><BedMeter s={s} /></div>
                  <p className="small" style={{ marginTop: 10 }}><CountNote s={s} /></p>
                  {stale && <Alert kind="warn"><p className="small">{t('staleWarn')}</p></Alert>}
                </>
              )}
            </section>

            <section className="block" aria-labelledby="hist-h">
              <h2 id="hist-h">{t('occupancy30')}</h2>
              {data.history.length ? (
                <OccupancyBars history={data.history} capacity={s.capacity}
                  labels={{ aria: t('occupancy30'), dusib: t('legendDusib'), staff: t('legendStaff'), over: t('legendOver') }} />
              ) : <p className="muted">{t('noHistory')}</p>}
            </section>

            <section className="block" aria-labelledby="elig-h">
              <h2 id="elig-h">{t('eligibility')}</h2>
              <p className="text-2" style={{ margin: 0 }}>{t(`elig_${s.category || 'general'}`)}</p>
              <p className="small muted" style={{ marginTop: 8 }}>{t(s.sourceName === 'DUSIB' ? 'eligNote' : 'eligNoteOther')}</p>
            </section>

            <section className="block" aria-labelledby="fac-h">
              <h2 id="fac-h">{t('facilities')}</h2>
              {s.facilities?.length ? (
                <ul className="facility-list">{s.facilities.map((f) => <li key={f} className="badge badge-outline">{t(`fac_${f}`)}</li>)}</ul>
              ) : <p className="muted" style={{ margin: 0 }}>{t('notListed')}</p>}
              {s.notes && <p className="text-2" style={{ marginTop: 12, marginBottom: 0 }}>{s.notes}</p>}
            </section>
          </div>

          <div style={{ minWidth: 0 }}>
            {s.lat != null && (
              <div className="block">
                <Suspense fallback={<div className="map-box short skeleton" />}>
                  <ShelterMap shelters={[s]} center={[s.lat, s.lng]} zoom={15} className="map-box short" popups={false} />
                </Suspense>
              </div>
            )}
            <section className="block" aria-labelledby="about-h">
              <h2 id="about-h">{t('aboutShelter')}</h2>
              <dl className="kv" style={{ borderTop: 0 }}>
                <dt>{t('whoFor')}</dt><dd>{t(`cat_${s.category || 'general'}`)}</dd>
                <dt>{t('capacity')}</dt><dd className="num">{s.capacity}</dd>
                <dt>{t('hours')}</dt><dd>{s.hours || <span className="muted">{t('hoursUnknown')}</span>}</dd>
                {s.area && <><dt>{t('area')}</dt><dd>{s.area}</dd></>}
                {s.shelterType && <><dt>{t('building')}</dt><dd>{s.shelterType}</dd></>}
                {s.agencyName && <><dt>{t('operator')}</dt><dd>{s.agencyName}</dd></>}
                {s.openedOn && <><dt>{t('openedOn', { date: '' }).trim()}</dt><dd>{fmtDate(s.openedOn, { day: 'numeric', month: 'short', year: 'numeric' })}</dd></>}
                {phones.length > 0 && <><dt>{t('contact')}</dt><dd>{phones.map((p) => <div key={p.n}><a href={`tel:${p.n}`} className="num">{p.n}</a> <span className="muted small">· {p.label}</span></div>)}</dd></>}
              </dl>
            </section>
            {s.sourceName && (
              <section className="block" aria-labelledby="src-h">
                <h2 id="src-h">{t('officialSource')}</h2>
                <p className="small text-2" style={{ marginBottom: 8 }}>
                  {s.sourceName === 'DUSIB' ? 'Delhi Urban Shelter Improvement Board (DUSIB), Govt. of NCT of Delhi' : s.sourceName}
                  {s.sourceCode ? ` · NS code ${s.sourceCode}` : ''}
                  {s.occupied != null ? ` · ${sourceLabel(s)}` : ''}
                </p>
                {s.sourceUrl && <a className="small link-arrow" href={s.sourceUrl} target="_blank" rel="noreferrer">{t('viewOnDusib')} <IconExternal width="14" height="14" /></a>}
                <p className="small muted" style={{ marginTop: 10 }}>{t('srcIndepV')}</p>
              </section>
            )}
            <Link to="/report?kind=self" className="btn btn-accent btn-block btn-lg"><IconHelp />{t('requestAssistance')}</Link>
          </div>
        </div>
      </div>
      <div className="sticky-actions" role="region" aria-label={t('actions')}>
        <a className="btn btn-primary" href={directionsUrl(s, city?.name)} target="_blank" rel="noreferrer"><IconRoute />{t('getDirections')}</a>
        {phones[0]
          ? <a className="btn btn-secondary" href={`tel:${phones[0].n}`}><IconPhone />{t('contactShelter')}</a>
          : <a className="btn btn-secondary" href={`tel:${fallback || '112'}`}><IconPhone />{fallback || '112'}</a>}
        <Link className="btn btn-accent" to="/report?kind=self"><IconHelp />{t('requestAssistance')}</Link>
      </div>
    </div>
  )
}
