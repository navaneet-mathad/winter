import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { Authenticator } from '@aws-amplify/ui-react'
import '@aws-amplify/ui-react/styles.css'
import '../amplify.js'
import { api, authConfigured, inCity, myReports, timeAgo } from '../api.js'
import { useAuth } from '../auth.jsx'
import { useCity } from '../city.jsx'
import { LANGS, useLang } from '../i18n.jsx'
import { usePoll } from '../components/common.jsx'
import { Alert, EmptyState, ErrorState, Skeleton, SkeletonList, useToast } from '../components/ui.jsx'
import { IconHelp, IconList } from '../components/icons.jsx'

const Volunteer = lazy(() => import('./Volunteer.jsx'))
const ShelterAdmin = lazy(() => import('./ShelterAdmin.jsx'))
const Gov = lazy(() => import('./Gov.jsx'))

const STATUS_BADGE = { open: 'badge-info', triaged: 'badge-warn', accepted: 'badge-primary', picked_up: 'badge-primary', at_shelter: 'badge-ok' }

export default function Account() {
  const { t } = useLang()
  const { status, activate } = useAuth()
  const { pathname } = useLocation()
  useEffect(() => { activate() }, [activate])
  if (pathname.startsWith('/volunteer')) return <Navigate to={pathname.replace('/volunteer', '/account/volunteer')} replace />
  if (!authConfigured()) {
    return <div className="container page page-narrow"><Alert kind="warn"><p>Sign-in is not configured on this deployment.</p></Alert></div>
  }
  if (status === 'loading') return <div className="container page"><Skeleton lines={4} /></div>
  if (status !== 'signedIn') {
    return (
      <div className="container page page-narrow">
        <h1 style={{ fontSize: 'clamp(1.8rem, 3.4vw, 2.4rem)' }}>{t('signInTitle')}</h1>
        <p className="text-2">{t('signInLead')}</p>
        <div className="row" style={{ marginBottom: 18 }}>
          <Link to="/report" className="btn btn-secondary"><IconHelp />{t('ctaReport')}</Link>
        </div>
        <Authenticator signUpAttributes={['email']} />
      </div>
    )
  }
  return <Dashboard />
}

function Dashboard() {
  const { t } = useLang()
  const { me, user, signOut, has, refresh } = useAuth()
  useEffect(() => { if (!me) refresh() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const email = me?.email || user?.signInDetails?.loginId || ''
  const roles = me?.roles || ['citizen']
  return (
    <div className="container page">
      <div className="dash-head">
        <div>
          <h1 style={{ fontSize: 'clamp(1.7rem, 3vw, 2.2rem)', marginBottom: 6 }}>{me?.name ? me.name : t('dashTitle')}</h1>
          <p className="muted small" style={{ margin: 0 }}>{t('signedInAs', { email })}</p>
          <div className="row" style={{ gap: 6, marginTop: 8 }}>
            {roles.map((r) => <span key={r} className={`badge ${r === 'gov_admin' ? 'badge-danger' : r === 'citizen' ? 'badge-outline' : 'badge-primary'}`}>{t(`role_${r}`)}</span>)}
          </div>
        </div>
        <button className="btn btn-secondary" onClick={signOut}>{t('signOut')}</button>
      </div>
      <nav className="tabs" aria-label={t('dashTitle')}>
        <NavLink end to="/account">{t('tabRequests')}</NavLink>
        {(has('volunteer') || has('gov_admin')) && <NavLink to="/account/volunteer">{t('tabVolunteer')}</NavLink>}
        {(has('shelter_admin') || has('gov_admin')) && <NavLink to="/account/shelter">{t('tabShelter')}</NavLink>}
        {has('gov_admin') && <NavLink to="/account/gov">{t('tabGov')}</NavLink>}
        <NavLink to="/account/profile">{t('tabProfile')}</NavLink>
      </nav>
      <Suspense fallback={<Skeleton lines={5} />}>
        <Routes>
          <Route index element={<MyRequests />} />
          <Route path="profile" element={<Profile />} />
          <Route path="volunteer/*" element={(has('volunteer') || has('gov_admin')) ? <Volunteer userId={me?.id} /> : <NoAccess role="volunteer" />} />
          <Route path="shelter/*" element={(has('shelter_admin') || has('gov_admin')) ? <ShelterAdmin /> : <NoAccess role="shelter_admin" />} />
          <Route path="gov/*" element={has('gov_admin') ? <Gov /> : <NoAccess role="gov_admin" />} />
        </Routes>
      </Suspense>
    </div>
  )
}

function NoAccess({ role }) {
  const { t } = useLang()
  return (
    <EmptyState title={`${t(`role_${role}`)}`} action={<Link className="btn btn-primary" to="/account/profile">{t('requestRole')}</Link>}>
      {t('requestRoleHint')}
    </EmptyState>
  )
}

function MyRequests() {
  const { t } = useLang()
  const { data, error, loading, reload } = usePoll(() => api.authGet('/me/reports'), 30000, [])
  const local = myReports.list()
  const serverIds = new Set((data?.reports || []).map((r) => r.reportId))
  const deviceOnly = local.filter((r) => !serverIds.has(r.id))
  return (
    <div className="stack">
      <div className="row-between">
        <h2 style={{ fontSize: '1.3rem', margin: 0 }}>{t('tabRequests')}</h2>
        <Link to="/report" className="btn btn-primary btn-sm"><IconHelp />{t('newRequest')}</Link>
      </div>
      {error && <ErrorState message={error} onRetry={reload} />}
      {loading && !data && <SkeletonList n={2} />}
      {data && !data.reports.length && !deviceOnly.length && (
        <EmptyState icon={IconList} title={t('myRequestsEmpty')} action={<Link to="/report" className="btn btn-primary">{t('newRequest')}</Link>} />
      )}
      {data?.reports.map((r) => (
        <Link key={r.reportId} to={`/track/${r.reportId}`} className="req-card card-link">
          <div className="row-between">
            <b>{r.kind === 'self' ? t('kindSelf') : t('kindOther')}</b>
            <span className={`badge ${STATUS_BADGE[r.status] || ''}`}>{t(`s_${r.status}`)}</span>
          </div>
          <div className="muted small">{timeAgo(r.createdAt)}{r.assignedShelterName ? ` · ${r.assignedShelterName}` : ''}{r.shelterResponse === 'accepted' ? ` · ${t('shelterAccepted')}` : ''}</div>
          {r.note && <p className="small text-2" style={{ margin: '6px 0 0' }}>{r.note}</p>}
        </Link>
      ))}
      {deviceOnly.length > 0 && (
        <>
          <h3 style={{ fontSize: '1rem', marginTop: 20 }}>{t('myReports')}</h3>
          {deviceOnly.map((r) => (
            <Link key={r.id} to={`/track/${r.id}`} className="req-card card-link">
              <span className="small">{timeAgo(r.at)}</span> <span className="muted small">· {r.id.slice(0, 8)}</span>
            </Link>
          ))}
        </>
      )}
    </div>
  )
}

function Profile() {
  const { t, setLang } = useLang()
  const { me, refresh } = useAuth()
  const toast = useToast()
  const [name, setName] = useState(me?.name || '')
  const [phone, setPhone] = useState(me?.phone || '')
  const [language, setLanguage] = useState(me?.language || document.documentElement.lang || 'en')
  const [saving, setSaving] = useState(false)
  useEffect(() => { setName(me?.name || ''); setPhone(me?.phone || '') }, [me?.name, me?.phone])

  async function save(e) {
    e.preventDefault()
    setSaving(true)
    try {
      await api.authPatch('/me', { name, phone, language })
      if (language) setLang(language)
      await refresh()
      toast(t('saved'))
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="grid grid-2" style={{ alignItems: 'start' }}>
      <form className="card" onSubmit={save} noValidate>
        <h2 style={{ fontSize: '1.2rem' }}>{t('tabProfile')}</h2>
        <div className="field">
          <label htmlFor="pf-name">{t('profileName')}</label>
          <input id="pf-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" />
        </div>
        <div className="field">
          <label htmlFor="pf-phone">{t('profilePhone')} <span className="muted">({t('optional')})</span></label>
          <input id="pf-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" />
        </div>
        <div className="field">
          <label htmlFor="pf-lang">{t('profileLang')}</label>
          <select id="pf-lang" value={language} onChange={(e) => setLanguage(e.target.value)}>
            {LANGS.map((l) => <option key={l.code} value={l.code}>{l.native} · {l.english}</option>)}
          </select>
        </div>
        <button className="btn btn-primary" disabled={saving}>{saving ? t('saving') : t('save')}</button>
      </form>
      <RoleRequest />
    </div>
  )
}

function RoleRequest() {
  const { t } = useLang()
  const { me, refresh } = useAuth()
  const { city } = useCity()
  const toast = useToast()
  const [role, setRole] = useState('volunteer')
  const [shelterId, setShelterId] = useState('')
  const [filter, setFilter] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const shelters = usePoll(() => api.get(inCity('/shelters', city)), 0, [city.id])
  const list = useMemo(() => {
    const term = filter.trim().toLowerCase()
    return (shelters.data?.shelters || []).filter((s) => !term || s.name.toLowerCase().includes(term) || (s.area || '').toLowerCase().includes(term)).slice(0, 200)
  }, [shelters.data, filter])
  const req = me?.roleRequest

  async function send(e) {
    e.preventDefault()
    setErr('')
    if (role === 'shelter_admin' && !shelterId) return setErr(t('whichShelter'))
    if (note.trim().length < 5) return setErr(t('aboutYou'))
    setBusy(true)
    try {
      await api.authPost('/me/role-request', { role, shelterId: role === 'shelter_admin' ? shelterId : undefined, note })
      await refresh()
      toast(t('requestPending', { role: t(`role_${role}`) }))
      setNote('')
    } catch (er) {
      setErr(er.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card" onSubmit={send} noValidate>
      <h2 style={{ fontSize: '1.2rem' }}>{t('yourRoles')}</h2>
      <div className="row" style={{ gap: 6, marginBottom: 12 }}>
        {(me?.roles || ['citizen']).map((r) => <span key={r} className="badge badge-primary">{t(`role_${r}`)}</span>)}
      </div>
      {me?.shelterNames && Object.keys(me.shelterNames).length > 0 && (
        <p className="small text-2">{t('tabShelter')}: {Object.values(me.shelterNames).join(', ')}</p>
      )}
      {req?.status === 'pending' && <Alert kind="info"><p className="small">{t('requestPending', { role: t(`role_${req.role}`) })}</p></Alert>}
      {req?.status === 'rejected' && <Alert kind="warn"><p className="small">{t('requestRejected', { role: t(`role_${req.role}`) })}</p></Alert>}
      {req?.status === 'approved' && <Alert kind="ok"><p className="small">{t('requestApproved', { role: t(`role_${req.role}`) })}</p></Alert>}
      <hr />
      <h3 style={{ fontSize: '1.05rem' }}>{t('requestRole')}</h3>
      <p className="small muted">{t('requestRoleHint')}</p>
      <div className="seg" role="group" aria-label={t('requestRole')} style={{ marginBottom: 14 }}>
        <button type="button" aria-pressed={role === 'volunteer'} onClick={() => setRole('volunteer')}>{t('role_volunteer')}</button>
        <button type="button" aria-pressed={role === 'shelter_admin'} onClick={() => setRole('shelter_admin')}>{t('role_shelter_admin')}</button>
      </div>
      {role === 'shelter_admin' && (
        <div className="field">
          <label htmlFor="rr-shelter">{t('whichShelter')} <span className="muted small">({city.name})</span></label>
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t('searchPlaceholder')} aria-label={t('search')} />
          <select id="rr-shelter" value={shelterId} onChange={(e) => setShelterId(e.target.value)} size={Math.min(6, Math.max(3, list.length))} aria-invalid={!!err && !shelterId}>
            {list.map((s) => <option key={s.shelterId} value={s.shelterId}>{s.name}{s.area ? ` — ${s.area}` : ''}</option>)}
          </select>
          {shelters.data && !list.length && <span className="hint">{t('noSheltersCity', { city: city.name })}</span>}
        </div>
      )}
      <div className="field">
        <label htmlFor="rr-note">{t('aboutYou')}</label>
        <textarea id="rr-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={3} aria-invalid={!!err && note.trim().length < 5} />
      </div>
      {err && <p className="field-error" role="alert">{err}</p>}
      <button className="btn btn-primary" disabled={busy}>{busy ? t('sending') : t('sendRequest')}</button>
    </form>
  )
}
