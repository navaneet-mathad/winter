/* SHELTR service worker.
   - App shell and built assets: cache, so the app opens without a connection.
   - Public shelter data (GET /shelters, /overview, /cities, /shelters/:id): network first, saved copy when
     offline. Saved data is shown with the night/time it was counted, never as live.
   - Never cached: anything signed-in (Authorization header), POST/PATCH, uploads, map tiles. */
const SHELL = 'sheltr-shell-v3'
const DATA = 'sheltr-data-v3'
const PUBLIC_DATA = /\/(shelters|overview|cities|coldwave|briefing|stats)(\/[^/]+)?(\?|$)/

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['./', './index.html', './manifest.webmanifest', './favicon.svg', './icon-192.png'])))
  self.skipWaiting()
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => ![SHELL, DATA].includes(k)).map((k) => caches.delete(k)))))
  self.clients.claim()
})
self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET' || req.headers.get('Authorization')) return
  const url = new URL(req.url)
  if (url.origin === self.location.origin) {
    if (req.mode === 'navigate') {
      e.respondWith(fetch(req).then((r) => { caches.open(SHELL).then((c) => c.put('./index.html', r.clone())); return r }).catch(() => caches.match('./index.html')))
      return
    }
    if (url.pathname.includes('/assets/') || /\.(png|svg|woff2?|webmanifest)$/.test(url.pathname)) {
      e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(SHELL).then((c) => c.put(req, copy)) } return r })))
    }
    return
  }
  if (url.hostname.endsWith('.execute-api.ap-south-1.amazonaws.com') && PUBLIC_DATA.test(url.pathname + url.search) && !url.pathname.includes('/codes')) {
    e.respondWith(fetch(req).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(DATA).then((c) => c.put(req, copy)) } return r }).catch(() => caches.match(req)))
  }
})
