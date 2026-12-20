import { Amplify } from 'aws-amplify'

let configured = false
/** Configure Amplify once (it is loaded only when sign-in is used or a session may exist). */
export function ensureAmplify() {
  const cfg = window.RBC_CONFIG || {}
  if (!configured && cfg.userPoolId && cfg.userPoolClientId) {
    Amplify.configure({
      Auth: { Cognito: { userPoolId: cfg.userPoolId, userPoolClientId: cfg.userPoolClientId, loginWith: { email: true } } },
    })
    configured = true
  }
  return configured
}
ensureAmplify()
