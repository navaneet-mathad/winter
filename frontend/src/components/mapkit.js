import L from 'leaflet'
import { bedState } from './common.jsx'

export { TILE_ATTR, TILE_URL } from './common.jsx'

/** Leaflet pin drawn with CSS (no image assets to break in the bundle). */
export const pinIcon = L.divIcon({ className: 'pin-icon', html: '<div class="pin"></div>', iconSize: [28, 28], iconAnchor: [14, 28] })
export const meIcon = L.divIcon({ className: 'pin-icon', html: '<div class="me-dot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] })

const iconCache = {}
/** Round marker with the free-bed count, coloured by availability. */
export function shelterIcon(s, selected = false) {
  const state = bedState(s)
  const label = s.freeBeds == null ? '?' : s.freeBeds > 99 ? '99+' : String(s.freeBeds)
  const key = `${state}|${label}|${selected}`
  if (!iconCache[key]) {
    iconCache[key] = L.divIcon({
      className: 'pin-icon',
      html: `<div class="smark ${state}${selected ? ' sel' : ''}">${label}</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      popupAnchor: [0, -14],
    })
  }
  return iconCache[key]
}
