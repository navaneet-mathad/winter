// DEMO MODE (VITE_DEMO=1): an in-browser fake backend with sample data for all cities, so the
// app can be previewed without AWS. Nothing is sent anywhere. The real backend lives in /backend.
import CITIES from './cities.json'

const now = () => new Date().toISOString()
const minsAgo = (m) => new Date(Date.now() - m * 60000).toISOString()
const uid = () => 'demo-' + Math.random().toString(16).slice(2, 10) + '-0000-4000-8000-' + Date.now().toString(16).padStart(12, '0').slice(-12)

const shelters = [
  ['dl-01', 'Kashmere Gate ISBT (sample)', 'Kashmere Gate', 28.6675, 77.228, 120, 104, 'K7Q2MA'],
  ['dl-02', 'Yamuna Pushta A (sample)', 'Yamuna Pushta', 28.656, 77.244, 150, 146, 'Y4P9TC'],
  ['dl-03', 'Jama Masjid (sample)', 'Old Delhi', 28.6507, 77.2334, 60, 51, 'J2M8RD'],
  ['dl-04', 'Paharganj (sample)', 'New Delhi Rly Stn', 28.643, 77.214, 70, 58, 'P6H3WN'],
  ['dl-05', 'Nizamuddin (sample)', 'Nizamuddin', 28.591, 77.2425, 90, 72, 'N5Z1KB'],
  ['dl-06', 'AIIMS Gate (sample)', 'AIIMS / Safdarjung', 28.5672, 77.21, 100, 93, 'A9G4LE'],
  ['dl-07', 'Rajghat (sample)', 'Rajghat', 28.6406, 77.2495, 70, 49, 'R3J7XF'],
  ['dl-08', 'Anand Vihar ISBT (sample)', 'Anand Vihar', 28.6469, 77.3159, 90, 70, 'V8A2QH'],
].map(([shelterId, name, area, lat, lng, capacity, occupied, checkinCode]) =>
  ({ shelterId, city: 'delhi', name, area, lat, lng, capacity, occupied, checkinCode, isSampleData: true }))

// Small seeded random so every visit shows the same sample data.
let seed = 7
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
const HILLS = new Set(['shimla', 'srinagar', 'leh', 'gangtok', 'shillong', 'kohima', 'dehradun', 'itanagar', 'aizawl', 'imphal'])
const CITY_TEMP = Object.fromEntries(CITIES.map((c) => {
  let t = 30 - (c.lat - 8) * 1.05 - (HILLS.has(c.id) ? 9 : 0) - (c.id === 'leh' ? 10 : 0)
  if (c.id === 'delhi') t = 4.2
  return [c.id, Math.round(t * 10) / 10]
}))
const DIRS = [['Central', 0, 0], ['North', 0.045, 0], ['South', -0.045, 0], ['East', 0, 0.05], ['West', 0, -0.05]]
const zonesByCity = {}
CITIES.filter((c) => c.id !== 'delhi').forEach((c) => {
  zonesByCity[c.id] = DIRS.map(([d, dl, dg], i) => {
    const cap = [30, 40, 50, 60, 80][Math.floor(rnd() * 5)]
    shelters.push({ shelterId: `${c.id}-${i + 1}`, city: c.id, name: `${d} ${c.name} shelter (sample)`, area: `${d} ${c.name}`,
      lat: c.lat + dl + (rnd() - 0.5) * 0.016, lng: c.lng + dg + (rnd() - 0.5) * 0.016, capacity: cap,
      occupied: Math.floor(cap * (0.55 + rnd() * 0.42)), checkinCode: `${c.id.slice(0, 3).toUpperCase()}${100 + i}`, isSampleData: true })
    return [`${c.id}-${d.toLowerCase()}`, `${d} ${c.name}`, c.lat + dl, c.lng + dg,
      Math.round((CITY_TEMP[c.id] - 1 + rnd() * 2.5) * 10) / 10, Math.floor(rnd() * 6)]
  })
})

const reports = [
  { reportId: uid(), city: 'delhi', status: 'triaged', lat: 28.6538, lng: 77.2462, createdAt: minsAgo(6), urgency: 5,
    urgencyReason: 'Elderly man, 4 °C, no blanket, lying on bare ground', triageSource: 'agent',
    summary: 'An elderly man is sleeping under the flyover without a blanket and is shivering.',
    transcript: 'फ्लाईओवर के नीचे एक बुज़ुर्ग आदमी हैं, कंबल नहीं है, काँप रहे हैं', transcriptLanguage: 'hi-IN',
    temperatureC: 4.2, facesBlurred: 1, assignedShelterId: 'dl-07', assignedShelterName: 'Rajghat (sample)', assignedShelterDistanceKm: 1.6 },
  { reportId: uid(), city: 'delhi', status: 'triaged', lat: 28.6421, lng: 77.2188, createdAt: minsAgo(14), urgency: 4,
    urgencyReason: 'Woman with a small child near the station, 5 °C', triageSource: 'agent',
    summary: 'A woman with a small child is sitting outside the station exit with one thin shawl.',
    note: 'mother and baby outside gate 2', temperatureC: 5.1, facesBlurred: 2,
    assignedShelterId: 'dl-04', assignedShelterName: 'Paharganj (sample)', assignedShelterDistanceKm: 0.5 },
  { reportId: uid(), city: 'delhi', status: 'accepted', lat: 28.5905, lng: 77.2471, createdAt: minsAgo(31), urgency: 3,
    urgencyReason: 'Adult man, covered with a blanket, 6 °C', triageSource: 'agent',
    summary: 'A man sleeping near the dargah wall, partly covered.', temperatureC: 6.0,
    assignedShelterId: 'dl-05', assignedShelterName: 'Nizamuddin (sample)', assignedShelterDistanceKm: 0.4,
    volunteerId: 'someone-else', volunteerEmail: 'priya@volunteer.demo', acceptedAt: minsAgo(20) },
]
let sheltered = 11

zonesByCity.delhi = [
  ['yamuna-pushta', 'Yamuna Pushta', 28.6545, 77.245, 3.4, 9, 4],
  ['kashmere-gate', 'Kashmere Gate', 28.667, 77.229, 3.9, 6, 16],
  ['old-delhi', 'Old Delhi / Jama Masjid', 28.656, 77.23, 4.3, 5, 9],
  ['ndls-paharganj', 'New Delhi Rly Stn / Paharganj', 28.643, 77.217, 4.8, 5, 12],
  ['nizamuddin', 'Nizamuddin / Sarai Kale Khan', 28.59, 77.249, 5.1, 4, 18],
  ['aiims', 'AIIMS / Safdarjung', 28.5675, 77.208, 5.6, 3, 7],
  ['anand-vihar', 'Anand Vihar', 28.6469, 77.3159, 6.4, 2, 20],
  ['okhla', 'Okhla', 28.5355, 77.271, 7.2, 1, 14],
].map(([zoneId, name, lat, lng, t, r]) => [zoneId, name, lat, lng, t, r])

function zonesFor(cityId) {
  return zonesByCity[cityId].map(([zoneId, name, lat, lng, t, r]) => {
  const beds = shelters.filter((s) => s.city === cityId && dist(lat, lng, s.lat, s.lng) <= 3).reduce((a, s) => a + free(s), 0)
  const cold = Math.max(0, Math.min(1, (14 - t) / 12))
  const score = Math.round(Math.min(100, cold * 55 + Math.min(r, 10) * 3.5 + (beds === 0 ? 10 : beds < 10 ? 5 : 0)))
  return { zoneId, name, lat, lng, tonightMinC: t, reportsLast7Days: r, freeBedsNearby: beds, riskScore: score,
    riskLevel: score >= 60 ? 'high' : score >= 35 ? 'medium' : 'low' }
  }).sort((a, b) => b.riskScore - a.riskScore)
}

const briefings = {}
function briefingFor(cityId) {
  if (briefings[cityId]) return briefings[cityId]
  const city = CITIES.find((c) => c.id === cityId)
  const zones = zonesFor(cityId)
  const minT = Math.min(...zones.map((z) => z.tonightMinC))
  const top = zones.filter((z) => z.riskLevel !== 'low').slice(0, 3)
  const pick = top.length ? top : zones.slice(0, 1)
  briefings[cityId] = cityId === 'delhi' ? { ...delhiBriefing, zones } : {
    pk: `briefing#${cityId}`, city: cityId, cityName: city.name, source: minT <= 9 ? 'agent' : 'rules',
    generatedAt: minsAgo(40), cityMinTempC: minT, zones,
    headline: minT <= 9 ? `Cold night in ${city.name}: ${minT.toFixed(1)} °C, cover ${pick[0].name} first`
      : `Mild night in ${city.name} (${minT.toFixed(1)} °C): normal patrols`,
    summary: minT <= 9 ? `${top.length} zone(s) at medium or high risk tonight. Move people early, before midnight.`
      : 'No cold-wave risk forecast tonight. Keep the usual rounds and respond to reports.',
    actions: pick.map((z) => ({ zone: z.name, volunteers: z.riskLevel === 'high' ? 3 : 2,
      by: z.riskLevel === 'high' ? '21:00' : '22:00', why: `${z.riskLevel} risk, ${z.freeBedsNearby} beds nearby` })),
  }
  return briefings[cityId]
}

const delhiBriefing = {
  pk: 'briefing#delhi', city: 'delhi', cityName: 'Delhi', source: 'agent', generatedAt: minsAgo(45), cityMinTempC: 3.4,
  headline: 'Coldest night this week: 3.4 °C, focus on Yamuna Pushta',
  summary: 'Two zones are high risk tonight. Yamuna Pushta had 9 reports this week and only 4 free beds nearby, so move people early and use Rajghat as overflow.',
  actions: [
    { zone: 'Yamuna Pushta', volunteers: 3, by: '21:00', why: 'Coldest zone, most reports, beds nearly full' },
    { zone: 'Kashmere Gate', volunteers: 2, by: '21:30', why: 'Many people near the ISBT, 3.9 °C forecast' },
    { zone: 'Old Delhi / Jama Masjid', volunteers: 2, by: '22:00', why: 'Medium-high risk, 9 beds free nearby' },
  ],
}

const free = (s) => Math.max(0, s.capacity - s.occupied)
const pub = ({ checkinCode, ...s }) => ({ ...s, freeBeds: free(s) })
const dist = (a, b, c, d) => {
  const R = 6371, r = Math.PI / 180
  const x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(x))
}

function fakeTriage(rep) {
  const text = (rep.note || '').toLowerCase()
  let u = CITY_TEMP[rep.city] <= 6 ? 3 : CITY_TEMP[rep.city] <= 12 ? 2 : 1
  const why = [`${CITY_TEMP[rep.city]} °C`]
  const signs = { elderly: /old|elder|budh|बुज़ु|बूढ़/, child: /child|baby|kid|bach|बच्च/, 'no blanket': /no blanket|kambal nahi|कंबल नहीं/, unwell: /sick|injur|unconscious|bimar|behosh|बीमार|बेहोश/ }
  Object.entries(signs).forEach(([k, re]) => { if (re.test(text)) { u++; why.push(k) } })
  const best = shelters.filter((s) => s.city === rep.city && free(s) > 0)
    .map((s) => ({ s, d: dist(rep.lat, rep.lng, s.lat, s.lng) })).sort((a, b) => a.d - b.d)[0]
  Object.assign(rep, {
    status: rep.status === 'open' ? 'triaged' : rep.status, urgency: Math.min(5, u), triageSource: 'agent',
    urgencyReason: `Demo triage: ${why.join(', ')}`, summary: rep.note || 'Photo/voice report (demo).',
    temperatureC: CITY_TEMP[rep.city], facesBlurred: rep.photoKey ? 1 : 0, triagedAt: now(),
    ...(best && { assignedShelterId: best.s.shelterId, assignedShelterName: best.s.name, assignedShelterDistanceKm: +best.d.toFixed(2) }),
  })
}

const fail = (msg) => { throw new Error(msg) }
const USER = { id: 'demo-volunteer', email: 'you@volunteer.demo' }

const nearest = (lat, lng) => CITIES.reduce((b, c) => (dist(lat, lng, c.lat, c.lng) < dist(lat, lng, b.lat, b.lng) ? c : b))

export async function demoRequest(method, path, body = {}) {
  await new Promise((r) => setTimeout(r, 250))
  const [p, qs] = path.split('?')
  const cityId = new URLSearchParams(qs || '').get('city') || body?.city || 'delhi'
  const inCity = (x) => x.city === cityId
  if (method === 'POST' && p === '/uploads') return { key: 'demo', url: '', fields: {} }
  if (method === 'POST' && p === '/reports') {
    if (!(body.note || body.photoKey || body.audioKey)) fail('Add a photo, a voice note or a short description')
    const rep = { reportId: uid(), city: nearest(body.lat, body.lng).id, status: 'open', lat: body.lat, lng: body.lng, note: body.note, photoKey: body.photoKey,
      audioKey: body.audioKey, createdAt: now(), updatedAt: now() }
    reports.unshift(rep)
    setTimeout(() => fakeTriage(rep), 3500)
    return { reportId: rep.reportId, status: 'open' }
  }
  if (method === 'GET' && p.startsWith('/track/')) {
    const r = reports.find((x) => x.reportId === p.slice(7)) || fail('Report not found')
    const { reportId, city, status, createdAt, urgency, assignedShelterName, acceptedAt, pickedUpAt, shelteredAt } = r
    return { reportId, city, status, createdAt, urgency, assignedShelterName, acceptedAt, pickedUpAt, shelteredAt }
  }
  if (p === '/cities') return { cities: CITIES }
  if (p === '/shelters') return { shelters: shelters.filter(inCity).map(pub) }
  if (p === '/coldwave') {
    const t = CITY_TEMP[cityId]
    return { pk: `coldwave#${cityId}`, city: cityId, tempC: t, thresholdC: 6, isActive: t <= 6, updatedAt: now() }
  }
  if (method === 'GET' && p === '/briefing') return briefingFor(cityId)
  if (method === 'POST' && p === '/briefing') { briefingFor(cityId).generatedAt = now(); return { ok: true } }
  if (p === '/stats') {
    const mine = reports.filter(inCity)
    const c = (s) => mine.filter((r) => r.status === s).length
    const base = cityId === 'delhi' ? sheltered : 0
    const cs = shelters.filter(inCity)
    return { city: cityId, reportedLast24h: mine.length + base, shelteredLast24h: base + c('at_shelter'),
      onTheWay: c('accepted') + c('picked_up'), waiting: c('open') + c('triaged'),
      freeBeds: cs.reduce((a, s) => a + free(s), 0), shelters: cs.length }
  }
  if (method === 'GET' && p === '/reports') return { reports: reports.filter(inCity).map((r) => ({ ...r })) }
  if (p === '/shelters/codes') return { shelters: shelters.filter(inCity).map((s) => ({ ...pub(s), checkinCode: s.checkinCode, qr: `RBC|${s.shelterId}|${s.checkinCode}` })) }
  if (method === 'PATCH' && p.startsWith('/reports/')) {
    const r = reports.find((x) => x.reportId === p.slice(9)) || fail('Report not found')
    const a = body.action
    if (a === 'accept') {
      if (!['open', 'triaged'].includes(r.status)) fail('This report was already updated by someone else. Refresh.')
      Object.assign(r, { status: 'accepted', volunteerId: USER.id, volunteerEmail: USER.email, acceptedAt: now() })
    } else if (a === 'release') {
      Object.assign(r, { status: 'triaged', volunteerId: undefined, volunteerEmail: undefined })
    } else if (a === 'picked_up') {
      Object.assign(r, { status: 'picked_up', pickedUpAt: now() })
    } else if (a === 'checkin') {
      let sid = body.shelterId, code = body.code
      if (body.qr?.startsWith('RBC|')) [, sid, code] = body.qr.split('|')
      const s = shelters.find((x) => x.shelterId === sid)
      if (!s || s.checkinCode !== String(code || '').toUpperCase()) fail('That QR code / shelter code is not valid')
      if (free(s) <= 0) fail(`${s.name} is full. Pick another shelter.`)
      s.occupied++
      Object.assign(r, { status: 'at_shelter', shelteredAt: now(), assignedShelterName: s.name })
      return { ok: true, shelter: s.name }
    }
    return { ok: true }
  }
  fail('Not found')
}

export const DEMO_USER = { userId: USER.id, signInDetails: { loginId: USER.email } }
