import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initPwa } from './components/PwaStatus'
import { initViewport } from './lib/viewport'
import { applyAppearance, DEFAULT_APPEARANCE, watchSystemMode } from './lib/theme'
import { useStore } from './store'
import { applyDeepLink, listenForLaunches, parseDeepLink } from './lib/deeplink'
import { completeRedirectSignIn, takeSignInError } from './lib/google'
import { finishAddingAccount, startAutoSync, syncAll } from './lib/sync'
import { simulateRemote } from './lib/debrief'
import { initReach } from './lib/reach'

// back from Google's full-page sign-in? take the token out of the URL before the router sees it
const fromGoogle = completeRedirectSignIn()

// opened from a link (?open=…): move it into the hash route before the router reads it
const link = parseDeepLink()
if (link) applyDeepLink(link)
listenForLaunches()

initPwa()
initViewport()
// theme, bezel and density before the first paint, and whenever they change
const appearance = () => useStore.getState().appearance ?? DEFAULT_APPEARANCE
applyAppearance(appearance())
useStore.subscribe((s, prev) => s.appearance !== prev.appearance && applyAppearance(appearance()))
watchSystemMode(appearance)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App openedFromLink={link} />
  </StrictMode>,
)

startAutoSync()
// after a Call / Text / Email from a person's page: ask on return whether you reached them
initReach()

// for the phone checks (scripts/check-phone.mjs): apply data as if a sync brought it from another device
;(window as unknown as { __casebookTest?: object }).__casebookTest = {
  remoteChange: (patch: Partial<import('./store').Data>, opts: { away?: boolean } = {}) => {
    const before = useStore.getState()
    useStore.getState().applyRemote(patch)
    simulateRemote(before, useStore.getState(), 'Test space', opts)
  },
}
// a redirect sign-in finishes once we know which account it was
fromGoogle?.then((r) => {
  // a sign-in that didn't work says why
  const why = takeSignInError()
  if (why) setTimeout(() => alert(`Sign-in: ${why}`), 300)
  if (!r) return
  if (r.adding) finishAddingAccount(r.email).then(() => syncAll(false)).catch(() => {})
  else syncAll(false).catch(() => {})
})
