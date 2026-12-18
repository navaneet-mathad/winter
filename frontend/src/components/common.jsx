import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { api, inCity } from '../api.js'
import { useCity } from '../city.jsx'
import { useLang } from '../i18n.jsx'

/** Call `fn` now and every `ms`. Returns { data, error, reload }. */
export function usePoll(fn, ms, deps = []) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const fnRef = useRef(fn)
  fnRef.current = fn
  const reload = async () => {
    try {
      setData(await fnRef.current())
      setError('')
    } catch (e) {
      setError(e.message)
    }
  }
  useEffect(() => {
    reload()
    if (!ms) return undefined
    const id = setInterval(reload, ms)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return { data, error, reload }
}

export function ColdWaveBanner() {
  const { t } = useLang()
  const { city } = useCity()
  const { data } = usePoll(() => api.get(inCity('/coldwave', city)), 60000, [city.id])
  if (!data?.isActive || data.city !== city.id) return null
  return (
    <div className="coldwave" role="alert">
      <span className="coldwave-icon" aria-hidden>❄</span>
      <span>{t('coldWaveOn', { t: Number(data.tempC).toFixed(1), city: city.name })}</span>
    </div>
  )
}

export function ImpactCounter() {
  const { t } = useLang()
  const { city } = useCity()
  const { data } = usePoll(() => api.get(inCity('/stats', city)), 20000, [city.id])
  const cells = [
    ['reportedLast24h', 'reported'],
    ['shelteredLast24h', 'sheltered'],
    ['onTheWay', 'onTheWay'],
    ['freeBeds', 'freeBeds'],
  ]
  return (
    <div className="impact">
      {cells.map(([k, label]) => (
        <div key={k} className="impact-cell">
          <div className="impact-num">{data ? data[k] : '–'}</div>
          <div className="impact-label">{t(label)}</div>
        </div>
      ))}
    </div>
  )
}

export function UrgencyBadge({ value }) {
  if (!value) return <span className="badge badge-muted">pending</span>
  return <span className={`badge urg-${value}`}>Urgency {value}/5</span>
}

export const RISK_COLORS = { high: '#ef4444', medium: '#f59e0b', low: '#22c55e' }
export const URGENCY_COLORS = { 1: '#22c55e', 2: '#84cc16', 3: '#f59e0b', 4: '#f97316', 5: '#ef4444' }

/** Leaflet pin drawn with CSS (no image assets to break in the bundle). */
export const pinIcon = L.divIcon({
  className: 'pin-icon',
  html: '<div class="pin"></div>',
  iconSize: [28, 28],
  iconAnchor: [14, 28],
})

export const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
export const TILE_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
