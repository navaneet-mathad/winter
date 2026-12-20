import React from 'react'
import { createRoot } from 'react-dom/client'
// Self-hosted fonts (no third-party requests from reporters' phones). Latin loads now;
// each Indian script loads only when that language is chosen (see i18n.jsx).
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/source-serif-4/400.css'
import '@fontsource/source-serif-4/600.css'
import '@fontsource/source-serif-4/700.css'
import '@fontsource/source-serif-4/600-italic.css'
import './styles.css'
import App from './App.jsx'

/** Deploy-time settings come from ./config.json (written by the deploy script), with
 *  build-time VITE_* variables as a fallback for local development. */
async function loadConfig() {
  let file = {}
  try {
    const res = await fetch('./config.json', { cache: 'no-store' })
    if (res.ok) file = await res.json()
  } catch {
    /* no config.json: local dev or demo mode */
  }
  return {
    apiUrl: file.apiUrl || import.meta.env.VITE_API_URL,
    userPoolId: file.userPoolId || import.meta.env.VITE_USER_POOL_ID,
    userPoolClientId: file.userPoolClientId || import.meta.env.VITE_USER_POOL_CLIENT_ID,
  }
}

loadConfig().then((cfg) => {
  window.RBC_CONFIG = cfg
  createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
})

// Installable app + offline fallback (production only).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}))
}
