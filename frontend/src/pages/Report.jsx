import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import { api, myReports, uploadMedia } from '../api.js'
import { nearestCity, useCity } from '../city.jsx'
import { pinIcon, TILE_ATTR, TILE_URL } from '../components/common.jsx'
import { useLang } from '../i18n.jsx'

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

  useEffect(() => {
    if (!navigator.geolocation) {
      setGps('fail')
      return
    }
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setPos([p.coords.latitude, p.coords.longitude])
        setCity(nearestCity(p.coords.latitude, p.coords.longitude).id)
        setGps('ok')
      },
      () => setGps('fail'),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    )
  }, [])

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
      setError('Microphone not available. Please type instead.')
    }
  }

  async function submit() {
    setError('')
    const location = pos || null
    if (!location) return setError(t('locationFail'))
    if (!photo && !audio && !note.trim()) return setError(t('needSomething'))
    setBusy(true)
    try {
      const [photoKey, audioKey] = await Promise.all([
        photo ? uploadMedia('photo', photo) : null,
        audio ? uploadMedia('audio', audio) : null,
      ])
      const { reportId } = await api.post('/reports', {
        lat: location[0],
        lng: location[1],
        note: note.trim(),
        photoKey: photoKey || undefined,
        audioKey: audioKey || undefined,
        uiLanguage: lang,
      })
      myReports.add(reportId)
      navigate(`/track/${reportId}`)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="report">
      <h2>{t('reportTitle')}</h2>
      <p className="emergency">{t('emergency')}</p>

      <section className="card">
        <h3><span className="step">1</span> {t('step1')}</h3>
        <p className={`small ${gps === 'fail' ? 'warn' : 'muted'}`}>
          {gps === 'locating' ? t('locating') : gps === 'ok' ? t('locationOk') : t('locationFail')}
        </p>
        <div className="map-small">
          <MapContainer key={pos ? 'gps' : city.id} center={pos || [city.lat, city.lng]} zoom={pos ? 17 : 12} scrollWheelZoom={false}>
            <TileLayer url={TILE_URL} attribution={TILE_ATTR} />
            <Recenter pos={gps === 'ok' ? pos : null} />
            <ClickToPlace onPick={setPos} />
            {pos && (
              <Marker
                position={pos}
                icon={pinIcon}
                draggable
                eventHandlers={{ dragend: (e) => setPos([e.target.getLatLng().lat, e.target.getLatLng().lng]) }}
              />
            )}
          </MapContainer>
        </div>
      </section>

      <section className="card">
        <h3><span className="step">2</span> {t('step2')}</h3>
        {photoUrl && <img src={photoUrl} alt="Your photo" className="photo-preview" />}
        <label className="btn btn-secondary">
          📷 {photo ? t('retake') : t('takePhoto')}
          <input type="file" accept="image/*" capture="environment" onChange={onPhoto} hidden />
        </label>
      </section>

      <section className="card">
        <h3><span className="step">3</span> {t('step3')}</h3>
        <p className="muted small">{t('voiceHint')}</p>
        {audioUrl ? (
          <div className="voice-row">
            <span>🎙 {t('voiceAdded')}</span>
            <audio src={audioUrl} controls />
            <button className="btn btn-ghost" onClick={() => { setAudio(null); setAudioUrl('') }}>
              {t('removeVoice')}
            </button>
          </div>
        ) : (
          <button className={`btn btn-mic ${recording ? 'is-recording' : ''}`} onClick={toggleRecording}>
            {recording ? `■ ${t('recording')} ${seconds}s / ${MAX_RECORD_SECONDS}s` : `🎙 ${t('speak')}`}
          </button>
        )}
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t('notePlaceholder')}
          maxLength={500}
          rows={3}
        />
      </section>

      {error && <p className="error">{error}</p>}
      <button className="btn btn-primary btn-xl" onClick={submit} disabled={busy || recording}>
        {busy ? t('sending') : t('submit')}
      </button>
    </div>
  )
}
