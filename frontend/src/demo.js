/** DEMO data: made-up shelters for cities without a public data feed. Off by default.
 *  Kept entirely in the browser: never sent to or stored in the database, never counted in
 *  government figures, and every shelter is marked DEMO. */
const KEY = 'sheltr-demo'

export function isDemo() {
  try {
    if (/[?&]demo=1\b/.test(window.location.search + window.location.hash)) localStorage.setItem(KEY, '1')
    if (/[?&]demo=0\b/.test(window.location.search + window.location.hash)) localStorage.removeItem(KEY)
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function setDemo(on) {
  try {
    if (on) localStorage.setItem(KEY, '1')
    else localStorage.removeItem(KEY)
  } catch { /* storage unavailable */ }
  // Every list on the page was loaded with or without demo shelters, so start fresh.
  const url = window.location.href.replace(/([?&])demo=[01]&?/, '$1').replace(/[?&]$/, '')
  window.history.replaceState(null, '', url)
  window.location.reload()
}

let cache = null
async function load() {
  if (!cache) cache = (await import('./demo/shelters.json')).default
  return cache
}

function lastNight() {
  const d = new Date()
  if (d.getHours() < 18) d.setDate(d.getDate() - 1)
  d.setHours(23, 0, 0, 0)
  return d
}

function shape(s) {
  const night = lastNight()
  return {
    ...s,
    freeBeds: s.occupied == null ? null : Math.max(0, s.capacity - s.occupied),
    occupancyAsOf: s.occupied == null ? undefined : night.toISOString(),
    occupancyNight: s.occupied == null ? undefined : night.toISOString().slice(0, 10),
  }
}

/** Add demo shelters to a public API response, when demo mode is on. */
export async function withDemo(path, data) {
  if (!isDemo() || !path.startsWith('/shelters?')) return data
  const city = new URLSearchParams(path.split('?')[1]).get('city') || ''
  const all = await load()
  const extra = city === 'all' ? Object.values(all).flat() : all[city] || []
  return { ...data, shelters: [...(data.shelters || []), ...extra.map(shape)] }
}

/** A single demo shelter, in the same shape as GET /shelters/{id}. */
export async function demoShelter(id) {
  const all = await load()
  const s = Object.values(all).flat().find((x) => x.shelterId === id)
  if (!s) throw new Error('Shelter not found')
  return { shelter: shape(s), history: [], sync: null }
}

export const isDemoId = (id) => /^demo-/.test(id || '')
