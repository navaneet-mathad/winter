
// Read at request time: main.jsx loads ./config.json (written at deploy time) before rendering.
export const apiUrl = () => ((window.RBC_CONFIG && window.RBC_CONFIG.apiUrl) || import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
/** Add ?city=<id> to a path. */
export const inCity = (path, city) => `${path}${path.includes('?') ? '&' : '?'}city=${encodeURIComponent(city.id)}`

async function request(method, path, body, auth = false) {
  const headers = { 'Content-Type': 'application/json' }
  if (auth && devToken()) {
    headers.Authorization = `Bearer ${devToken()}`
  } else if (auth) {
    await import('./amplify.js')
    const { fetchAuthSession } = await import('aws-amplify/auth')
    const session = await fetchAuthSession()
    const token = session.tokens?.idToken?.toString()
    if (!token) throw new Error('Please sign in again')
    headers.Authorization = `Bearer ${token}`
  }
  let res
  try {
    res = await fetch(`${apiUrl()}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error('No internet connection, or the server could not be reached.')
  }
  const data = await res.json().catch(() => ({}))
  if (res.status === 429) throw new Error('Too many requests. Please wait a moment and try again.')
  if (!res.ok) throw new Error(data.error || data.message || `Request failed (${res.status})`)
  return data
}

/** Local development only (removed from production builds): sign in as a test user against tests/devserver.py. */
export const devToken = () => (import.meta.env.DEV ? localStorage.getItem('rbc-dev-token') : null)
export const authConfigured = () => !!(devToken() || (window.RBC_CONFIG && window.RBC_CONFIG.userPoolId && window.RBC_CONFIG.userPoolClientId))

export const api = {
  get: async (p) => {
    const m = p.match(/^\/shelters\/(demo-[^/?]+)$/)
    const demo = await import('./demo.js')
    if (m) return demo.demoShelter(decodeURIComponent(m[1]))
    return demo.withDemo(p, await request('GET', p))
  },
  post: (p, b) => request('POST', p, b),
  authGet: (p) => request('GET', p, undefined, true),
  authPost: (p, b) => request('POST', p, b ?? {}, true),
  authPatch: (p, b) => request('PATCH', p, b, true),
}

/** Upload a Blob straight to private S3 using a presigned POST from our API. */
export async function uploadMedia(kind, blob) {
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

/** "5 minutes ago" in the page language (Intl.RelativeTimeFormat). */
export function timeAgo(iso) {
  if (!iso) return ''
  const s = Math.round((new Date(iso).getTime() - Date.now()) / 1000)
  if (Number.isNaN(s)) return ''
  const lang = document.documentElement.lang || 'en'
  let rtf
  try { rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }) } catch { rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' }) }
  const a = Math.abs(s)
  if (a < 60) return rtf.format(0, 'second')
  if (a < 3600) return rtf.format(Math.round(s / 60), 'minute')
  if (a < 86400) return rtf.format(Math.round(s / 3600), 'hour')
  return rtf.format(Math.round(s / 86400), 'day')
}

export const hoursSince = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / 3600000 : Infinity)
