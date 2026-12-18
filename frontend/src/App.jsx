import { lazy, Suspense, useEffect, useState } from 'react'
import { HashRouter, Link, NavLink, Route, Routes } from 'react-router-dom'
import { LangProvider, useLang } from './i18n.jsx'
import { DEMO } from './api.js'
import { CITIES, CityPicker, CityProvider } from './city.jsx'
import Home from './pages/Home.jsx'
import Report from './pages/Report.jsx'
import Track from './pages/Track.jsx'
import RiskMap from './pages/RiskMap.jsx'
const Volunteer = lazy(() => import('./pages/Volunteer.jsx'))

/** Moving aurora + soft snowfall behind everything, so the glass has something to frost. */
function Backdrop() {
  return (
    <div className="backdrop" aria-hidden>
      <span className="aurora a1" />
      <span className="aurora a2" />
      <span className="aurora a3" />
      <span className="snow s1" />
      <span className="snow s2" />
      <span className="grain" />
    </div>
  )
}

function NavLinks({ className }) {
  const { t } = useLang()
  return (
    <div className={className}>
      <NavLink to="/report" className="nav-link">{t('navReport')}</NavLink>
      <NavLink to="/risk" className="nav-link">{t('navRisk')}</NavLink>
      <NavLink to="/volunteer" className="nav-link">{t('navVolunteer')}</NavLink>
    </div>
  )
}

function Header() {
  const { lang, toggle, t } = useLang()
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])

  return (
    <header className={`nav-wrap ${scrolled ? 'is-scrolled' : ''}`}>
      <nav className="navbar glass" aria-label="Main">
        <Link to="/" className="brand">
          <span className="brand-mark" aria-hidden>
            <svg viewBox="0 0 32 32" width="20" height="20"><path d="M5 16 16 6l11 10v11H5z" fill="currentColor" /><rect x="13" y="19" width="6" height="8" rx="1.5" fill="#0b1220" /></svg>
          </span>
          <span className="brand-text">Raat Basera <b>Connect</b></span>
        </Link>

        <NavLinks className="nav-links" />

        <div className="nav-tools">
          <CityPicker />
          <button className="glass-chip lang" onClick={toggle} aria-label="Switch language">
            {lang === 'en' ? 'हिं' : 'EN'}
          </button>
        </div>
      </nav>
      {DEMO && <div className="demo-pill glass">Demo preview · sample data · nothing is sent</div>}
    </header>
  )
}

function Footer() {
  const { t } = useLang()
  const states = new Set(CITIES.map((c) => c.state)).size
  return (
    <footer className="footer-wrap">
      <div className="footer glass">
        <div className="footer-brand">
          <div className="brand"><span className="brand-mark sm" aria-hidden>⌂</span> Raat Basera <b>Connect</b></div>
          <p>{t('tagline')} Live in {CITIES.length} cities across {states} states and union territories.</p>
          <p className="sos">Unconscious or injured? Call <a href="tel:112">112</a> (112) first.</p>
        </div>
        <div className="footer-col">
          <h4>Use it</h4>
          <Link to="/report">{t('reportCta')}</Link>
          <Link to="/risk">{t('riskCta')}</Link>
          <Link to="/volunteer">{t('volunteerCta')}</Link>
        </div>
        <div className="footer-col">
          <h4>Built on AWS</h4>
          <div className="chips">
            {['Bedrock', 'Strands Agents', 'Rekognition', 'Transcribe', 'Lambda', 'DynamoDB', 'S3', 'Cognito', 'SNS', 'EventBridge', 'Amplify'].map((s) => (
              <span key={s} className="chip">{s}</span>
            ))}
          </div>
        </div>
        <div className="footer-bottom">
          <span>WeMakeDevs × AWS Winter Hacks 2026</span>
          <span>Shelter data is sample data · Map © OpenStreetMap contributors · Weather: Open-Meteo.com</span>
        </div>
      </div>
    </footer>
  )
}

export default function App() {
  return (
    <LangProvider>
      <CityProvider>
        <HashRouter>
          <Backdrop />
          <Header />
          <main className="page">
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/report" element={<Report />} />
              <Route path="/track/:id" element={<Track />} />
              <Route path="/risk" element={<RiskMap />} />
              <Route path="/volunteer/*" element={<Suspense fallback={<p className="muted">Loading…</p>}><Volunteer /></Suspense>} />
            </Routes>
          </main>
          <Footer />
          {/* Phone tab bar lives outside the blurred navbar: a backdrop-filter parent would trap position: fixed */}
          <nav className="tabbar glass" aria-label="Main (mobile)"><NavLinks className="tabbar-links" /></nav>
        </HashRouter>
      </CityProvider>
    </LangProvider>
  )
}
