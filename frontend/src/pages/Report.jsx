import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import { api, myReports, uploadMedia } from '../api.js'
import { findPlace, shortName } from '../place.js'
import { nearestCity, useCity } from '../city.jsx'
import 'leaflet/dist/leaflet.css'
import { pinIcon, TILE_ATTR, TILE_URL } from '../components/mapkit.js'
import { useLang } from '../i18n.jsx'
import { useAuth } from '../auth.jsx'
import { Alert, useToast } from '../components/ui.jsx'
import { IconMic, IconPhone, IconShield } from '../components/icons.jsx'

const NEEDS = ['general', 'women', 'families', 'children', 'disabled']

const MAX_RECORD_SECONDS = 30

/** Re-encode the photo on the phone: max 1280px JPEG, EXIF (incl. GPS) stripped, small upload. */
async function compressPhoto(file) {
  let source
  try {
    source = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    source = await new Promise((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('Could not read that photo'))
      img.src = URL.createObjectURL(file)
    })
  }
  const scale = Math.min(1, 1280 / Math.max(source.width, source.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(source.width * scale)
  canvas.height = Math.round(source.height * scale)
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82))
}

function pickAudioType() {
  const options = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']
  return options.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || ''
}

function Recenter({ pos }) {
  const map = useMap()
  useEffect(() => {
    if (pos) map.setView(pos, 17)
  }, [pos, map])
  return null
}

function ClickToPlace({ onPick }) {
  useMapEvents({ click: (e) => onPick([e.latlng.lat, e.latlng.lng]) })
  return null
}

export default function Report() {
  const { t, lang } = useLang()
  const { city, setCity } = useCity()
  const navigate = useNavigate()
  const toast = useToast()
  const { status } = useAuth()
  const [params] = useSearchParams()
  const [kind, setKind] = useState(params.get('kind') === 'self' ? 'self' : 'other')
  const [need, setNeed] = useState('general')
  const [people, setPeople] = useState(1)
  const [phone, setPhone] = useState('')
  const [pos, setPos] = useState(null)
  const [gps, setGps] = useState('locating')
  const [photo, setPhoto] = useState(null)
  const [photoUrl, setPhotoUrl] = useState('')
  const [audio, setAudio] = useState(null)
  const [audioUrl, setAudioUrl] = useState('')
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const recorder = useRef(null)
  const timer = useRef(null)

  const [focus, setFocus] = useState(null)
  const [placeQ, setPlaceQ] = useState('')
  const [places, setPlaces] = useState(null)
  const [placeBusy, setPlaceBusy] = useState(false)
  const [placeErr, setPlaceErr] = useState('')
  const [placeName, setPlaceName] = useState('')

  function locate() {
    if (!navigator.geolocation) {
      setGps('fail')
      return
    }
    setGps('locating')
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const here = [p.coords.latitude, p.coords.longitude]
        setPos(here); setFocus(here); setPlaceName('')
        setCity(nearestCity(here[0], here[1]).id)
        setGps('ok')
      },
      () => setGps('fail'),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    )
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { locate() }, [])

  async function searchPlace(e) {
    e.preventDefault()
    setPlaceErr(''); setPlaces(null)
    if (!placeQ.trim()) return
    setPlaceBusy(true)
    try {
      const found = await findPlace(placeQ, city)
      if (!found.length) setPlaceErr(t('searchNoResult', { q: placeQ.trim() }))
      else if (found.length === 1) pickPlace(found[0])
      else setPlaces(found.slice(0, 4))
    } catch (err) {
      setPlaceErr(err.message)
    } finally {
      setPlaceBusy(false)
    }
  }

  function pickPlace(p) {
    const at = [p.lat, p.lng]
    setPos(at); setFocus(at); setPlaces(null); setPlaceName(shortName(p.name))
    if (p.city && p.city !== city.id) setCity(p.city)
  }

  useEffect(() => () => clearInterval(timer.current), [])

  async function onPhoto(e) {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const blob = await compressPhoto(file)
      setPhoto(blob)
      setPhotoUrl(URL.createObjectURL(blob))
    } catch (err) {
      setError(err.message)
    }
  }

  async function toggleRecording() {
    if (recording) {
      recorder.current?.stop()
      return
    }
    setError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const type = pickAudioType()
      const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
      const chunks = []
      rec.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data)
      rec.onstop = () => {
        clearInterval(timer.current)
        stream.getTracks().forEach((tr) => tr.stop())
        const blob = new Blob(chunks, { type: (rec.mimeType || type || 'audio/webm').split(';')[0] })
        setAudio(blob)
        setAudioUrl(URL.createObjectURL(blob))
        setRecording(false)
      }
      recorder.current = rec
      rec.start()
      setRecording(true)
      setSeconds(0)
      timer.current = setInterval(() => {
        setSeconds((s) => {
          if (s + 1 >= MAX_RECORD_SECONDS) rec.state === 'recording' && rec.stop()
          return s + 1
        })
      }, 1000)
    } catch {
      setError(t('micUnavailable'))
    }
  }

  const phoneDigits = phone.replace(/\D/g, '').slice(-10)
  const phoneBad = phone.trim() !== '' && !/^[6-9]\d{9}$/.test(phoneDigits)

  async function submit() {
    setError('')
    const location = pos || null
    if (!location) return setError(t('locationFail'))
    if (kind === 'other' && !photo && !audio && !note.trim()) return setError(t('needSomething'))
    if (phoneBad) return setError(t('phoneInvalid'))
    setBusy(true)
    try {
      const [photoKey, audioKey] = await Promise.all([
        kind === 'other' && photo ? uploadMedia('photo', photo) : null,
        audio ? uploadMedia('audio', audio) : null,
      ])
      const body = {
        kind,
        need,
        people: kind === 'self' ? people : 1,
        phone: phoneDigits || undefined,
        lat: location[0],
        lng: location[1],
        note: note.trim(),
        photoKey: photoKey || undefined,
        audioKey: audioKey || undefined,
        uiLanguage: lang,
      }
      const { reportId } = status === 'signedIn' ? await api.authPost('/me/reports', body) : await api.post('/reports', body)
      myReports.add(reportId)
      toast(t('sentOk'))
      navigate(`/track/${reportId}`)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const self = kind === 'self'
  return (
    <>
    <div className="help-hero">
      <div className="container page-narrow" style={{ margin: '0 auto' }}>
        <div className="eyebrow">{t('helpPageEyebrow')}</div>
        <h1 className="page-title" style={{ marginBottom: 8 }}>{self ? t('reportSelfTitle') : t('reportTitle')}</h1>
        <div className="call-first" role="note">
          <b>{t('callFirst')}</b>
          <a href="tel:112" className="btn"><IconPhone />{t('call112')}</a>
        </div>
      </div>
    </div>
    <div className="container page-narrow" style={{ margin: '0 auto', paddingBottom: 72 }}>
      <section className="flow-step" aria-labelledby="who-h">
        <h2 id="who-h">{t('whoNeeds')}</h2>
        <div className="choice-grid" role="group" aria-labelledby="who-h">
          <button type="button" className="choice" aria-pressed={!self} onClick={() => setKind('other')}>
            <span><b>{t('kindOther')}</b><span className="muted">{t('kindOtherHint')}</span></span>
          </button>
          <button type="button" className="choice" aria-pressed={self} onClick={() => setKind('self')}>
            <span><b>{t('kindSelf')}</b><span className="muted">{t('kindSelfHint')}</span></span>
          </button>
        </div>
        {status === 'signedIn' && <p className="small muted" style={{ margin: '12px 0 0' }}>{t('signedInNote')}</p>}
      </section>

      <section className="flow-step" aria-labelledby="where-h">
        <h2 id="where-h"><span className="step-num">1</span>{self ? t('whereYou') : t('step1')}</h2>
        <p className={`small ${gps === 'fail' && !placeName ? 'warn-text' : 'muted'}`} role="status">
          {placeName ? t('placeSet', { place: placeName }) : gps === 'locating' ? t('locating') : gps === 'ok' ? t('locationOk') : t('locationFail')}
        </p>
        <form className="place-search" onSubmit={searchPlace} role="search">
          <label htmlFor="place-q" className="label">{t('placeLabel')}</label>
          <div className="search-row">
            <input id="place-q" value={placeQ} onChange={(e) => setPlaceQ(e.target.value)} placeholder={t('placePh', { city: city.name })}
              autoComplete="off" enterKeyHint="search" aria-describedby="place-hint" />
            <button type="submit" className="btn btn-primary" disabled={placeBusy}>{placeBusy ? t('locating') : t('placeFind')}</button>
          </div>
          <p id="place-hint" className="small muted" style={{ margin: '6px 0 0' }}>{t('placeHint')}</p>
          {placeErr && <p className="small warn-text" role="alert" style={{ margin: '6px 0 0' }}>{placeErr}</p>}
          {places && (
            <ul className="place-results" aria-label={t('placePick')}>
              {places.map((p) => (
                <li key={`${p.lat},${p.lng}`}><button type="button" onClick={() => pickPlace(p)}>{shortName(p.name)}<span className="small muted">{p.name.split(',').slice(3, 5).join(',')}</span></button></li>
              ))}
            </ul>
          )}
          {gps !== 'locating' && <button type="button" className="linkish small" style={{ marginTop: 8 }} onClick={locate}>{t('useMyLocation')}</button>}
        </form>
        <div className="map-small">
          <MapContainer key={pos ? 'gps' : city.id} center={pos || [city.lat, city.lng]} zoom={pos ? 17 : 12} scrollWheelZoom={false} style={{ height: '100%' }}>
            <TileLayer url={TILE_URL} attribution={TILE_ATTR} />
            <Recenter pos={focus} />
            <ClickToPlace onPick={setPos} />
            {pos && (
              <Marker position={pos} icon={pinIcon} draggable
                eventHandlers={{ dragend: (e) => setPos([e.target.getLatLng().lat, e.target.getLatLng().lng]) }} />
            )}
          </MapContainer>
        </div>
      </section>

      {self ? (
        <section className="flow-step" aria-labelledby="need-h">
          <h2 id="need-h"><span className="step-num">2</span>{t('needType')}</h2>
          <div className="filter-chips" role="group" aria-labelledby="need-h" style={{ marginBottom: 16 }}>
            {NEEDS.map((n) => <button key={n} type="button" className="fchip" aria-pressed={need === n} onClick={() => setNeed(n)}>{t(`cat_${n}`)}</button>)}
          </div>
          <div className="grid grid-2">
            <div className="field">
              <label htmlFor="people">{t('people')}</label>
              <input id="people" type="number" inputMode="numeric" min={1} max={20} value={people}
                onChange={(e) => setPeople(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} />
            </div>
            <div className="field">
              <label htmlFor="phone">{t('phoneLabel')}</label>
              <input id="phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)}
                placeholder="98xxxxxxxx" aria-invalid={phoneBad} aria-describedby="phone-hint" />
              <span id="phone-hint" className={phoneBad ? 'field-error' : 'hint'}>{phoneBad ? t('phoneInvalid') : t('phoneHint')}</span>
            </div>
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="note">{t('describeSelf')}</label>
            <textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('describeSelfPh')} maxLength={500} rows={3} />
          </div>
        </section>
      ) : (
        <>
          <section className="flow-step" aria-labelledby="photo-h">
            <h2 id="photo-h"><span className="step-num">2</span>{t('step2')}</h2>
            <p className="privacy-note" style={{ marginTop: 0 }}><IconShield />{t('privacy')} {t('dignityNote')}</p>
            {photoUrl && <img src={photoUrl} alt="" className="photo-preview" />}
            <label className="btn btn-secondary">
              📷 {photo ? t('retake') : t('takePhoto')}
              <input type="file" accept="image/*" capture="environment" onChange={onPhoto} className="sr-only" />
            </label>
          </section>

          <section className="flow-step" aria-labelledby="tell-h">
            <h2 id="tell-h"><span className="step-num">3</span>{t('step3')}</h2>
            <p className="muted small">{t('voiceHint')}</p>
            {audioUrl ? (
              <div className="voice-row">
                <span>🎙 {t('voiceAdded')}</span>
                <audio src={audioUrl} controls />
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setAudio(null); setAudioUrl('') }}>{t('removeVoice')}</button>
              </div>
            ) : (
              <button type="button" className={`btn btn-secondary btn-mic ${recording ? 'is-recording' : ''}`} onClick={toggleRecording} style={{ marginBottom: 12 }}>
                <IconMic />{recording ? `${t('recording')} ${seconds}s / ${MAX_RECORD_SECONDS}s` : t('speak')}
              </button>
            )}
            <label htmlFor="note2" className="sr-only">{t('notePlaceholder')}</label>
            <textarea id="note2" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('notePlaceholder')} maxLength={500} rows={3} />
            <div className="field" style={{ marginTop: 14, marginBottom: 0 }}>
              <label htmlFor="phone2">{t('phoneLabel')}</label>
              <input id="phone2" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)}
                placeholder="98xxxxxxxx" aria-invalid={phoneBad} aria-describedby="phone2-hint" />
              <span id="phone2-hint" className={phoneBad ? 'field-error' : 'hint'}>{phoneBad ? t('phoneInvalid') : t('phoneHint')}</span>
            </div>
          </section>
        </>
      )}

      <div style={{ marginTop: 22 }}>
        <h3 style={{ fontSize: '1.05rem' }}>{t('whatNext')}</h3>
        <p className="text-2 small">{t('whatNextBody')}</p>
      </div>
      {error && <div style={{ marginTop: 16 }}><Alert kind="danger"><p>{error}</p></Alert></div>}
      <button className="btn btn-primary btn-xl" style={{ marginTop: 14 }} onClick={submit} disabled={busy || recording}>
        {busy ? t('sending') : t('submit')}
      </button>
    </div>
    </>
  )
}
