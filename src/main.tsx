import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initPwa } from './components/PwaStatus'
import { initViewport } from './lib/viewport'
import { applyDeepLink, listenForLaunches, parseDeepLink } from './lib/deeplink'
import { completeRedirectSignIn } from './lib/google'
import { finishAddingAccount, startAutoSync, syncAll } from './lib/sync'

// back from Google's full-page sign-in? take the token out of the URL before the router sees it
const fromGoogle = completeRedirectSignIn()

// opened from a link (?open=…): move it into the hash route before the router reads it
const link = parseDeepLink()
if (link) applyDeepLink(link)
listenForLaunches()

initPwa()
initViewport()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App openedFromLink={link} />
  </StrictMode>,
)

startAutoSync()
// a redirect sign-in finishes once we know which account it was
fromGoogle?.then((r) => {
  if (!r) return
  if (r.adding) finishAddingAccount(r.email).then(() => syncAll(false)).catch(() => {})
  else syncAll(false).catch(() => {})
})
