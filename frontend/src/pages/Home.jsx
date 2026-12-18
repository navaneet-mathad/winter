import { Link } from 'react-router-dom'
import { myReports, timeAgo } from '../api.js'
import { ColdWaveBanner, ImpactCounter } from '../components/common.jsx'
import { useLang } from '../i18n.jsx'
import { useCity } from '../city.jsx'

export default function Home() {
  const { t } = useLang()
  const { city } = useCity()
  const mine = myReports.list()
  return (
    <>
      <ColdWaveBanner />
      <section className="hero">
        <span className="hero-kicker glass-chip static"><span className="pin-dot" aria-hidden /> {t('inCity', { city: city.name })}{city.state !== city.name && ` · ${city.state}`}</span>
        <h1>{t('tagline')}</h1>
        <p className="lead">{t('intro')}</p>
        <Link to="/report" className="btn btn-primary btn-xl">
          {t('reportCta')}
        </Link>
        <p className="muted small">{t('privacy')}</p>
      </section>

      <ImpactCounter />

      <div className="grid-2">
        <Link to="/risk" className="tile">
          <span className="tile-icon" aria-hidden>🗺</span>
          <span>{t('riskCta')}</span>
        </Link>
        <Link to="/volunteer" className="tile">
          <span className="tile-icon" aria-hidden>🤝</span>
          <span>{t('volunteerCta')}</span>
        </Link>
      </div>

      {mine.length > 0 && (
        <section className="card">
          <h3>{t('myReports')}</h3>
          <ul className="plain-list">
            {mine.map((r) => (
              <li key={r.id}>
                <Link to={`/track/${r.id}`}>Report #{r.id.slice(0, 8)}</Link>
                <span className="muted small"> · {timeAgo(r.at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card how">
        <h3>How it works</h3>
        <ol>
          <li><b>You report</b> with a photo, your voice (Hindi, English, Tamil, Telugu) or a few words.</li>
          <li><b>AI triage agent</b> blurs faces, checks the live temperature, reads the photo and your words, and sets urgency.</li>
          <li><b>Volunteers</b> nearby are alerted, accept the report and pick the person up.</li>
          <li><b>QR check-in</b> at the shelter door confirms the person is safe, and the bed count updates.</li>
        </ol>
      </section>
    </>
  )
}
