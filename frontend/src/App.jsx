import { lazy, Suspense, useEffect, useRef } from 'react'
import { HashRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { CityPicker, CityProvider } from './city.jsx'
import { LangProvider, LanguagePicker, useLang } from './i18n.jsx'
import { ThemeProvider, useTheme } from './theme.jsx'
import { AuthProvider, useAuth } from './auth.jsx'
import { ConfirmProvider, Skeleton, ToastProvider } from './components/ui.jsx'
import { IconBed, IconHelp, IconHome, IconMoon, IconSun, IconUser } from './components/icons.jsx'
import Landing from './pages/Landing.jsx'

// Every other page loads on demand (smaller first download on slow phones).
const Shelters = lazy(() => import('./pages/Shelters.jsx'))
const ShelterDetail = lazy(() => import('./pages/ShelterDetail.jsx'))
const Report = lazy(() => import('./pages/Report.jsx'))
const Track = lazy(() => import('./pages/Track.jsx'))
const RiskMap = lazy(() => import('./pages/RiskMap.jsx'))
const Account = lazy(() => import('./pages/Account.jsx'))

export const GITHUB = 'https://github.com/navaneet-mathad/winter'

function Brand() {
  const { t } = useLang()
  return (
    <Link to="/" className="brand" aria-label="Raat Basera Connect, home">
      <span className="brand-mark" aria-hidden>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 11 12 4l9 7" /><path d="M5 10v10h14V10" /><path d="M14.5 13.5a2.5 2.5 0 1 1-3.4-2.3 2 2 0 0 0 3.4 2.3z" /></svg>
      </span>
      <span>Raat Basera Connect<small>{t('brandSub')}</small></span>
    </Link>
  )
}

function Header() {
  const { t } = useLang()
  const { theme, toggle } = useTheme()
  const { status } = useAuth()
  return (
    <header className="site-header">
      <div className="container nav">
        <Brand />
        <nav className="nav-links" aria-label="Main">
          <NavLink to="/shelters">{t('navFind')}</NavLink>
          <NavLink to="/report">{t('navGetHelp')}</NavLink>
          <NavLink to="/risk">{t('navRisk')}</NavLink>
          <NavLink to="/account">{status === 'signedIn' ? t('navDashboard') : t('navSignIn')}</NavLink>
        </nav>
        <div className="nav-tools">
          <CityPicker />
          <LanguagePicker />
          <button className="chip-btn icon" onClick={toggle} aria-label={`${t('theme')}: ${theme === 'dark' ? t('themeDark') : t('themeLight')}`}>
            {theme === 'dark' ? <IconSun width="18" height="18" /> : <IconMoon width="18" height="18" />}
          </button>
        </div>
      </div>
    </header>
  )
}

function TabBar() {
  const { t } = useLang()
  const { status } = useAuth()
  return (
    <nav className="tabbar" aria-label="Main (mobile)">
      <NavLink end to="/"><IconHome />{t('navHome')}</NavLink>
      <NavLink to="/shelters"><IconBed />{t('navFind')}</NavLink>
      <NavLink to="/report"><IconHelp />{t('navGetHelp')}</NavLink>
      <NavLink to="/account"><IconUser />{status === 'signedIn' ? t('navDashboard') : t('navSignIn')}</NavLink>
    </nav>
  )
}

function Footer() {
  const { t } = useLang()
  return (
    <footer className="site-footer">
      <div className="container">
        <div className="footer-grid">
          <div>
            <Brand />
            <p className="small" style={{ marginTop: 12, maxWidth: '40ch' }}>{t('footAbout')}</p>
          </div>
          <div>
            <h4>{t('footPlatform')}</h4>
            <ul>
              <li><Link to="/shelters">{t('navFind')}</Link></li>
              <li><Link to="/report">{t('navGetHelp')}</Link></li>
              <li><Link to="/risk">{t('navRisk')}</Link></li>
              <li><Link to="/account">{t('navDashboard')}</Link></li>
            </ul>
          </div>
          <div>
            <h4>{t('footData')}</h4>
            <ul>
              <li><a href="https://delhishelterboard.in/occupancy-report/" target="_blank" rel="noreferrer">{t('footDataDusib')}</a></li>
              <li><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{t('footDataOsm')}</a></li>
              <li><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">{t('footDataMeteo')}</a></li>
              <li><a href={GITHUB} target="_blank" rel="noreferrer">{t('footSource')}</a></li>
            </ul>
          </div>
          <div>
            <h4>{t('footHelp')}</h4>
            <ul>
              <li><a href="tel:112"><b>112</b> · {t('h112')}</a></li>
              <li><a href="tel:14461"><b>14461</b> · {t('h14461')}</a></li>
              <li><a href="tel:181"><b>181</b> · {t('h181')}</a></li>
              <li><a href="tel:1098"><b>1098</b> · {t('h1098')}</a></li>
            </ul>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© 2026 Raat Basera Connect · WeMakeDevs × AWS Winter Hacks</span>
          <span>{t('footDisclaimer')}</span>
        </div>
      </div>
    </footer>
  )
}

function ScrollToTop() {
  const { pathname } = useLocation()
  const last = useRef(pathname)
  useEffect(() => {
    if (last.current === pathname) return
    last.current = pathname
    window.scrollTo(0, 0)
    document.getElementById('main')?.focus({ preventScroll: true }) // announce the new page to screen readers
  }, [pathname])
  return null
}

function Fallback() {
  return <div className="container page"><Skeleton lines={4} /></div>
}

function Shell() {
  const { t } = useLang()
  return (
    <>
      <a href="#main" className="skip-link" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus() }}>{t('skip')}</a>
      <Header />
      <main id="main" tabIndex={-1} style={{ outline: 'none' }}>
        <Suspense fallback={<Fallback />}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/shelters" element={<Shelters />} />
            <Route path="/shelters/:id" element={<ShelterDetail />} />
            <Route path="/report" element={<Report />} />
            <Route path="/track/:id" element={<Track />} />
            <Route path="/risk" element={<RiskMap />} />
            <Route path="/account/*" element={<Account />} />
            <Route path="/volunteer/*" element={<Account />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </main>
      <Footer />
      <TabBar />
    </>
  )
}

function NotFound() {
  return (
    <div className="container page page-narrow">
      <h1>Page not found</h1>
      <p className="text-2">The page you are looking for does not exist.</p>
      <Link className="btn btn-primary" to="/">Go to the home page</Link>
    </div>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <LangProvider>
        <CityProvider>
          <AuthProvider>
            <ToastProvider>
              <ConfirmProvider>
                <HashRouter>
                  <ScrollToTop />
                  <Shell />
                </HashRouter>
              </ConfirmProvider>
            </ToastProvider>
          </AuthProvider>
        </CityProvider>
      </LangProvider>
    </ThemeProvider>
  )
}
