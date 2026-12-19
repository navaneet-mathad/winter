import { fetchAuthSession } from 'aws-amplify/auth'
import { demoRequest } from './demo.js'

export const DEMO = import.meta.env.VITE_DEMO === '1'

// Read at request time: main.jsx loads ./config.json (written at deploy time) before rendering.
export const apiUrl = () => ((window.RBC_CONFIG && window.RBC_CONFIG.apiUrl) || import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
/** Add ?city=<id> to a path. */
export const inCity = (path, city) => `${path}${path.includes('?') ? '&' : '?'}city=${encodeURIComponent(city.id)}`

async function request(method, path, body, auth = false) {
  if (DEMO) return demoRequest(method, path, body)
  const headers = { 'Content-Type': 'application/json' }
  if (auth) {
    const session = await fetchAuthSession()
    const token = session.tokens?.idToken?.toString()
    if (!token) throw new Error('Please sign in again')
    headers.Authorization = `Bearer ${token}`
  }
  const res = await fetch(`${apiUrl()}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || data.message || `Request failed (${res.status})`)
  return data
}

export const api = {
  get: (p) => request('GET', p),
  post: (p, b) => request('POST', p, b),
  authGet: (p) => request('GET', p, undefined, true),
  authPost: (p, b) => request('POST', p, b ?? {}, true),
  authPatch: (p, b) => request('PATCH', p, b, true),
}

/** Upload a Blob straight to private S3 using a presigned POST from our API. */
export async function uploadMedia(kind, blob) {
  if (DEMO) return `demo-${kind}`
  const contentType = (blob.type || '').split(';')[0]
  const { key, url, fields } = await api.post('/uploads', { kind, contentType })
  const form = new FormData()
  Object.entries(fields).forEach(([k, v]) => form.append(k, v))
  form.append('file', blob)
  const res = await fetch(url, { method: 'POST', body: form })
  if (!res.ok) throw new Error(`Upload failed (${res.status})`)
  return key
}

/** Small local list of reports made from this phone, so the reporter can come back to track them. */
export const myReports = {
  list() {
    try {
      return JSON.parse(localStorage.getItem('rbc-my-reports') || '[]')
    } catch {
      return []
    }
  },
  add(id) {
    try {
      const list = [{ id, at: new Date().toISOString() }, ...myReports.list()].slice(0, 10)
      localStorage.setItem('rbc-my-reports', JSON.stringify(list))
    } catch {
      /* storage unavailable: tracking link still works */
    }
  },
}

export function timeAgo(iso) {
  if (!iso) return ''
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return `${Math.floor(s / 86400)} d ago`
}
