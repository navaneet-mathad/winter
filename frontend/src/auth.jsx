import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { api, authConfigured, devToken } from './api.js'

/** Who is signed in, and their roles (from the server: GET /me).
 *  The sign-in library loads only if a session may exist or the account page is opened. */
const AuthCtx = createContext(null)
const mayHaveSession = () => {
  if (devToken()) return true
  try {
    return Object.keys(localStorage).some((k) => k.startsWith('CognitoIdentityServiceProvider.'))
  } catch {
    return false
  }
}
async function amp() {
  await import('./amplify.js')
  const [auth, utils] = await Promise.all([import('aws-amplify/auth'), import('aws-amplify/utils')])
  return { ...auth, Hub: utils.Hub }
}

export function AuthProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', user: null, me: null })
  const [wanted, setWanted] = useState(mayHaveSession)

  const refresh = useCallback(async () => {
    if (!authConfigured()) return setState({ status: 'signedOut', user: null, me: null })
    if (devToken()) {
      const [, sub, email] = devToken().split(':')
      let me = null
      try { me = await api.authGet('/me') } catch { me = null }
      return setState({ status: 'signedIn', user: { userId: sub, signInDetails: { loginId: email } }, me })
    }
    try {
      const { getCurrentUser, fetchAuthSession } = await amp()
      const user = await getCurrentUser()
      await fetchAuthSession()
      let me = null
      try { me = await api.authGet('/me') } catch { me = null }
      setState({ status: 'signedIn', user, me })
    } catch {
      setState({ status: 'signedOut', user: null, me: null })
    }
  }, [])

  useEffect(() => {
    if (!wanted) { setState({ status: 'signedOut', user: null, me: null }); return undefined }
    let stop = () => {}
    refresh()
    if (devToken()) return undefined
    amp().then(({ Hub }) => {
      stop = Hub.listen('auth', ({ payload }) => {
        if (['signedIn', 'signedOut', 'tokenRefresh'].includes(payload.event)) refresh()
      })
    }).catch(() => {})
    return () => stop()
  }, [wanted, refresh])

  const signOut = async () => {
    if (devToken()) { localStorage.removeItem('rbc-dev-token'); return setState({ status: 'signedOut', user: null, me: null }) }
    const { signOut: out } = await amp()
    await out()
    setState({ status: 'signedOut', user: null, me: null })
  }
  const has = (role) => !!state.me?.roles?.includes(role)
  /** Call from the account page: loads the sign-in library and starts listening for sign-in. */
  const activate = useCallback(() => setWanted(true), [])
  return <AuthCtx.Provider value={{ ...state, refresh, signOut, has, activate, wanted }}>{children}</AuthCtx.Provider>
}
export const useAuth = () => useContext(AuthCtx)
