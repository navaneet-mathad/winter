import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import CITIES from './cities.json'
import { useLang } from './i18n.jsx'

export { CITIES }
export const CITY_BY_ID = Object.fromEntries(CITIES.map((c) => [c.id, c]))
const DEFAULT = import.meta.env.VITE_DEFAULT_CITY || 'delhi'

function distanceKm(a, b, c, d) {
  const r = Math.PI / 180
  const x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(x))
}

export { distanceKm }

export function nearestCity(lat, lng) {
  return CITIES.reduce((best, c) => (distanceKm(lat, lng, c.lat, c.lng) < distanceKm(lat, lng, best.lat, best.lng) ? c : best))
}

const CityContext = createContext(null)

function initialCity() {
  try {
    const saved = localStorage.getItem('rbc-city')
    if (saved && CITY_BY_ID[saved]) return saved
  } catch {
    /* storage unavailable */
  }
  return CITY_BY_ID[DEFAULT] ? DEFAULT : CITIES[0].id
}

export function CityProvider({ children }) {
  const [cityId, setCityId] = useState(initialCity)
  const setCity = (id) => {
    if (!CITY_BY_ID[id]) return
    setCityId(id)
    try {
      localStorage.setItem('rbc-city', id)
    } catch {
      /* ignore */
    }
  }
  const value = useMemo(() => ({ city: CITY_BY_ID[cityId], setCity }), [cityId])
  return <CityContext.Provider value={value}>{children}</CityContext.Provider>
}

export const useCity = () => useContext(CityContext)

/** Searchable city switcher. */
export function CityPicker() {
  const { city, setCity } = useCity()
  const { t } = useLang()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const box = useRef(null)
  const input = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    input.current?.focus()
    const onDoc = (e) => box.current && !box.current.contains(e.target) && setOpen(false)
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const term = q.trim().toLowerCase()
  const matches = CITIES.filter((c) => !term || c.name.toLowerCase().includes(term) || c.state.toLowerCase().includes(term))
  const byState = matches.reduce((acc, c) => ((acc[c.state] ||= []).push(c), acc), {})
  const choose = (id) => {
    setCity(id)
    setOpen(false)
    setQ('')
  }

  return (
    <div className="rel" ref={box}>
      <button className="chip-btn" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open}
        aria-label={`${t('city')}: ${city.name}`}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>
        <span>{city.name}</span>
        <span className="chev" aria-hidden>▾</span>
      </button>
      {open && (
        <div className="popover" role="dialog" aria-label={t('chooseCity')}>
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && matches[0] && choose(matches[0].id)}
            placeholder={t('searchCities', { n: CITIES.length })} aria-label={t('searchCities', { n: CITIES.length })} />
          <div className="pop-list" role="listbox" aria-label={t('chooseCity')}>
            {Object.entries(byState).sort(([a], [b]) => a.localeCompare(b)).map(([state, list]) => (
              <div key={state} role="group" aria-label={state}>
                <div className="pop-group">{state}</div>
                {list.map((c) => (
                  <button key={c.id} role="option" aria-selected={c.id === city.id} className="pop-opt" onClick={() => choose(c.id)}>
                    {c.name}
                  </button>
                ))}
              </div>
            ))}
            {matches.length === 0 && <p className="muted small">{t('noCity', { q })}</p>}
          </div>
        </div>
      )}
    </div>
  )
}
