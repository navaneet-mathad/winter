import { Link, useParams } from 'react-router-dom'
import { api, timeAgo } from '../api.js'
import { UrgencyBadge, usePoll } from '../components/common.jsx'
import { useLang } from '../i18n.jsx'

const STEPS = ['open', 'triaged', 'accepted', 'picked_up', 'at_shelter']
const STEP_TIME = { open: 'createdAt', accepted: 'acceptedAt', picked_up: 'pickedUpAt', at_shelter: 'shelteredAt' }

export default function Track() {
  const { id } = useParams()
  const { t } = useLang()
  const { data, error } = usePoll(() => api.get(`/track/${id}`), 5000, [id])
  const current = data ? STEPS.indexOf(data.status) : -1
  const done = data?.status === 'at_shelter'

  return (
    <div className="track">
      <h2>{done ? '✅ ' + t('s_at_shelter') : t('trackTitle')}</h2>
      <p className="muted">{t('trackKeep')}</p>
      {error && <p className="error">{error}</p>}

      <ol className="timeline">
        {STEPS.map((s, i) => (
          <li key={s} className={i < current ? 'done' : i === current ? 'current' : ''}>
            <span className="dot" />
            <div>
              <div>{t(`s_${s}`)}</div>
              {i <= current && data?.[STEP_TIME[s]] && (
                <div className="muted small">{timeAgo(data[STEP_TIME[s]])}</div>
              )}
              {s === 'triaged' && i <= current && (
                <div className="small">
                  <UrgencyBadge value={data.urgency} />
                  {data.assignedShelterName && (
                    <span className="muted"> · {t('shelter')}: {data.assignedShelterName}</span>
                  )}
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>

      <p className="emergency">{t('emergency')}</p>
      <Link to="/" className="btn btn-ghost">← {t('back')}</Link>
    </div>
  )
}
