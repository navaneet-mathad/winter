import { lazy, Suspense } from 'react'
import { HashRouter, Link, Route, Routes } from 'react-router-dom'
import { LangProvider, useLang } from './i18n.jsx'
import Home from './pages/Home.jsx'
import Report from './pages/Report.jsx'
import Track from './pages/Track.jsx'
import RiskMap from './pages/RiskMap.jsx'
const Volunteer = lazy(() => import('./pages/Volunteer.jsx'))

function Header() {
  const { lang, toggle } = useLang()
  return (
    <header className="topbar">
      <Link to="/" className="brand">
        <span className="brand-mark" aria-hidden>⌂</span>
        <span>
          Raat Basera <b>Connect</b>
        </span>
      </Link>
      <button className="lang-toggle" onClick={toggle} aria-label="Switch language">
        {lang === 'en' ? 'हिंदी' : 'English'}
      </button>
    </header>
  )
}

export default function App() {
  return (
    <LangProvider>
      <HashRouter>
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
        <footer className="footer">
          Built for WeMakeDevs × AWS Winter Hacks · Shelter data shown is sample data ·
          Map © OpenStreetMap contributors · Weather by Open-Meteo.com
        </footer>
      </HashRouter>
    </LangProvider>
  )
}
