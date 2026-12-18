import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import CITIES from './cities.json'

export { CITIES }
export const CITY_BY_ID = Object.fromEntries(CITIES.map((c) => [c.id, c]))
const DEFAULT = import.meta.env.VITE_DEFAULT_CITY || 'delhi'

function distanceKm(a, b, c, d) {
  const r = Math.PI / 180
  const x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(x))
}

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

/** Searchable city switcher that lives in the glass navbar. */
export function CityPicker() {
  const { city, setCity } = useCity()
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
    <div className="city-picker" ref={box}>
      <button className="glass-chip" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open}>
        <span className="pin-dot" aria-hidden />
        <span className="city-name">{city.name}</span>
        <span className="chev" aria-hidden>▾</span>
      </button>
      {open && (
        <div className="city-pop" role="dialog" aria-label="Choose your city">
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && matches[0] && choose(matches[0].id)}
            placeholder={`Search ${CITIES.length} cities or states`}
            aria-label="Search cities"
          />
          <div className="city-list" role="listbox">
            {Object.entries(byState).sort(([a], [b]) => a.localeCompare(b)).map(([state, list]) => (
              <div key={state}>
                <div className="city-state">{state}</div>
                {list.map((c) => (
                  <button key={c.id} role="option" aria-selected={c.id === city.id}
                    className={c.id === city.id ? 'city-opt is-on' : 'city-opt'} onClick={() => choose(c.id)}>
                    {c.name}
                  </button>
                ))}
              </div>
            ))}
            {matches.length === 0 && <p className="muted small">No city matches “{q}”.</p>}
          </div>
        </div>
      )}
    </div>
  )
}
