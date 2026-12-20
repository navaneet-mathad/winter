import { Link, useParams } from 'react-router-dom'
import { api, timeAgo } from '../api.js'
import { UrgencyBadge, usePoll } from '../components/common.jsx'
import { Alert, ErrorState, Skeleton } from '../components/ui.jsx'
import { IconBed, IconPhone } from '../components/icons.jsx'
import { useLang } from '../i18n.jsx'

const STEPS = ['open', 'triaged', 'accepted', 'picked_up', 'at_shelter']
const STEP_TIME = { open: 'createdAt', accepted: 'acceptedAt', picked_up: 'pickedUpAt', at_shelter: 'shelteredAt' }

export default function Track() {
  const { id } = useParams()
  const { t } = useLang()
  const { data, error, loading, reload } = usePoll(() => api.get(`/track/${encodeURIComponent(id)}`), 8000, [id])
  const current = data ? STEPS.indexOf(data.status) : -1
  const done = data?.status === 'at_shelter'

  return (
    <div className="container page page-narrow">
      <div className="eyebrow">{t('helpPageEyebrow')}</div>
      <h1 className="page-title">{done ? t('s_at_shelter') : t('trackTitle')}</h1>
      <p className="text-2">{t('trackKeep')}</p>
      {error && <ErrorState message={error} onRetry={reload} />}
      {loading && !data && <Skeleton lines={5} />}

      {data && (
        <div className="card">
          <ol className="timeline" aria-label={t('trackTitle')}>
            {STEPS.map((s, i) => (
              <li key={s} className={i < current ? 'done' : i === current ? 'current' : ''} aria-current={i === current ? 'step' : undefined}>
                <span className="dot" aria-hidden />
                <div>
                  <div>{t(`s_${s}`)}</div>
                  {i <= current && data[STEP_TIME[s]] && <div className="muted small">{timeAgo(data[STEP_TIME[s]])}</div>}
                  {s === 'triaged' && i <= current && (
                    <div className="small" style={{ marginTop: 4 }}><UrgencyBadge value={data.urgency} /></div>
                  )}
                </div>
              </li>
            ))}
          </ol>

          {current >= 1 && !done && (
            data.assignedShelterId ? (
              <Alert kind={data.shelterResponse === 'accepted' ? 'ok' : 'info'} icon={IconBed}>
                <p><b>{t('suggested')}:</b> <Link to={`/shelters/${data.assignedShelterId}`}>{data.assignedShelterName}</Link>
                  {data.assignedShelterDistanceKm != null && <span className="muted"> · {t('kmAway', { n: data.assignedShelterDistanceKm })}</span>}</p>
                <p className="small">{data.shelterResponse === 'accepted' ? t('shelterAccepted') : t('shelterPending')}</p>
              </Alert>
            ) : <Alert kind="info"><p className="small">{t('noShelterYet')}</p></Alert>
          )}
        </div>
      )}

      <div style={{ marginTop: 16 }}><Alert kind="danger" icon={IconPhone}><p>{t('emergency')}</p></Alert></div>
      <div className="row" style={{ marginTop: 16 }}>
        <Link to="/" className="btn btn-secondary">← {t('back')}</Link>
        <Link to="/shelters" className="btn btn-ghost">{t('navFind')}</Link>
      </div>
    </div>
  )
}
