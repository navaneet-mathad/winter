import { api } from './api.js'

/** Turn a typed place or 6-digit PIN into map points. Names are searched inside the current city
 *  first (so "Majestic" finds the one in Bengaluru), then across India if nothing matches. */
export async function findPlace(term, city) {
  const q = term.trim()
  if (/^\d{6}$/.test(q)) return (await api.get(`/geocode?pin=${q}`)).results || []
  if (q.length < 3) throw new Error('Type at least 3 letters, or a 6-digit PIN code')
  const inCity = city && !q.toLowerCase().includes(city.name.toLowerCase())
  if (inCity) {
    const local = (await api.get(`/geocode?q=${encodeURIComponent(`${q}, ${city.name}`)}`)).results || []
    if (local.length) return local
  }
  return (await api.get(`/geocode?q=${encodeURIComponent(q)}`)).results || []
}

/** "Majestic, Gandhi Nagar, Bengaluru, ..." -> "Majestic, Gandhi Nagar" */
export const shortName = (name) => (name || '').split(',').slice(0, 3).join(',').trim()
