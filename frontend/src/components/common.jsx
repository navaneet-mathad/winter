import { useEffect, useRef, useState } from 'react'
import { api, hoursSince, inCity, timeAgo } from '../api.js'
import { useCity } from '../city.jsx'
import { useLang } from '../i18n.jsx'
import { fmtDate } from './ui.jsx'

/** Call `fn` now and every `ms`. Returns { data, error, loading, reload }. */
export function usePoll(fn, ms, deps = []) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const fnRef = useRef(fn)
  fnRef.current = fn
  const reload = async () => {
    try {
      setData(await fnRef.current())
      setError('')
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    setLoading(true)
    setData(null)
    reload()
    if (!ms) return undefined
    const id = setInterval(() => document.visibilityState === 'visible' && reload(), ms)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return { data, error, loading, reload }
}

export function ColdWaveBanner() {
  const { t } = useLang()
  const { city } = useCity()
  const { data } = usePoll(() => api.get(inCity('/coldwave', city)), 120000, [city.id])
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
  const { data } = usePoll(() => api.get(inCity('/stats', city)), 30000, [city.id])
  const cells = [['reportedLast24h', 'reported'], ['shelteredLast24h', 'sheltered'], ['onTheWay', 'onTheWay'], ['freeBeds', 'freeBeds']]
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

export const RISK_COLORS = { high: '#dc2626', medium: '#d97706', low: '#16a34a' }
export const URGENCY_COLORS = { 1: '#16a34a', 2: '#65a30d', 3: '#d97706', 4: '#ea580c', 5: '#dc2626' }

export const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
export const TILE_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

// ---------------------------------------------------------------- shelter availability
/** ok (5+ free) / mid (1-4) / full / unk (never reported) */
export function bedState(s) {
  if (s.freeBeds == null) return 'unk'
  if (s.freeBeds <= 0) return 'full'
  return s.freeBeds < 5 ? 'mid' : 'ok'
}

export function directionsUrl(s, area) {
  if (s.lat != null) return `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.name} night shelter ${area || ''}`)}`
}

export function sourceLabel(s) {
  if (s.occupancySource === 'shelter_staff') return 'shelter staff'
  if (s.occupancySource === 'dusib' || s.sourceName === 'DUSIB') return 'DUSIB report'
  return s.sourceName || ''
}

/** "Count for the night of 19 Dec · Source: DUSIB report" — or "Beds not reported yet". */
export function CountNote({ s, withSource = true }) {
  const { t } = useLang()
  if (s.occupied == null) return <span className="asof">{t('notReported')}</span>
  const when = s.occupancySource === 'shelter_staff'
    ? t('countStaff', { when: timeAgo(s.occupancyAsOf) })
    : t('countNight', { date: fmtDate(s.occupancyNight || (s.occupancyAsOf || '').slice(0, 10)) })
  const stale = hoursSince(s.occupancyAsOf) > 48
  return (
    <span className={`asof${stale ? ' warn-text' : ''}`}>
      {when}{withSource && s.occupancySource !== 'shelter_staff' ? ` · ${t('bySource', { source: sourceLabel(s) })}` : ''}
    </span>
  )
}

export function BedMeter({ s }) {
  if (s.occupied == null || !s.capacity) return null
  const used = Math.min(100, Math.round((s.occupied / s.capacity) * 100))
  const st = bedState(s)
  return <div className={`meter ${st === 'full' ? 'full' : st === 'mid' ? 'mid' : ''}`} aria-hidden><span style={{ width: `${used}%` }} /></div>
}
