/**
 * Track the screen area the app can use and expose it to CSS.
 *
 *   --app-h      full height of the app (see the iOS note below)
 *   --gap        how much shorter than that iOS claims the viewport is (0 normally)
 *   --vv-top     offset of the visible area from the top of the layout viewport
 *   --vv-height  height of the visible area (above the keyboard when it's open)
 *   --kb         height of the keyboard (0 when closed)
 *   html.kb-open        a keyboard is showing
 *   html.ios-standalone running as a Home Screen app on iPhone/iPad
 *
 * The keyboard: on iOS (and Android Chrome with interactive-widget=resizes-visual) it shrinks only
 * the visual viewport, so `position: fixed; bottom: 0` would end up hidden behind it.
 *
 * iOS 26 Home Screen apps: with viewport-fit=cover and the translucent status bar, WebKit often
 * reports the viewport one status-bar height too short (100dvh, innerHeight and visualViewport all
 * agree on the wrong number), sometimes correcting itself later. That left a strip below the tab
 * bar and made the layout flutter. There, the real height comes from the screen itself (portrait or
 * landscape), and everything that spans the screen is sized from --app-h.
 */
export const DEBUG_KEY = 'casebook-vpdebug'

/** Is a text field (one that brings up the on-screen keyboard) focused? */
function typing() {
  const el = document.activeElement
  return !!el && el.matches('textarea, [contenteditable], input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=range]):not([type=color]):not([type=file])')
}

export function initViewport() {
  const root = document.documentElement
  const nav = navigator as Navigator & { standalone?: boolean }
  const iosStandalone =
    (nav.standalone === true || matchMedia('(display-mode: standalone)').matches) &&
    (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1))
  root.classList.toggle('ios-standalone', iosStandalone)
  const iPhone = /iPhone|iPod/.test(navigator.userAgent)
  const vv = window.visualViewport
  let raf = 0
  // optional on-screen readout of what the browser reports (Settings → About), for troubleshooting
  let debug: HTMLElement | null = null
  try {
    if (localStorage.getItem(DEBUG_KEY) === '1') {
      debug = document.createElement('pre')
      debug.className = 'vp-debug'
      document.body.appendChild(debug)
      setInterval(() => update(), 500)
    }
  } catch {
    /* storage unavailable */
  }
  const update = () => {
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(() => {
      const reported = window.innerHeight
      let appH = reported
      if (iosStandalone) {
        const long = Math.max(screen.width, screen.height)
        const short = Math.min(screen.width, screen.height)
        const landscape = window.innerWidth > window.innerHeight
        appH = Math.max(reported, landscape ? short : long)
      }
      const vvH = vv ? vv.height : reported
      const vvTop = vv ? vv.offsetTop : 0
      let kb = Math.max(0, reported - vvH - vvTop)
      // A Home Screen app sizes itself from the screen, so a keyboard that shrinks the whole page
      // (rather than only the visible area) must be measured against the screen too. Only while
      // typing, so iOS's short-viewport bug (a status bar's worth) is never taken for a keyboard.
      if (iosStandalone && typing()) kb = Math.max(kb, appH - vvH - vvTop)
      let kbOpen = kb > (iosStandalone ? 150 : 80)
      let visible = kbOpen ? vvH : appH
      let how = kbOpen ? 'measured' : 'none'
      // Some iOS versions don't report the keyboard to a Home Screen app at all (nothing resizes).
      // On iPhone, while typing, assume a typical keyboard rather than hide half the sheet behind it.
      if (!kbOpen && iosStandalone && iPhone && typing()) {
        const landscape = window.innerWidth > window.innerHeight
        // (keyboard plus the ˄ ˅ ✓ bar iOS puts above it; iOS slides the page up by vv.offsetTop
        // to reveal the field, which --vv-top follows, so the visible height is just screen − keyboard)
        kb = Math.round(appH * (landscape ? 0.6 : 0.44))
        visible = appH - kb
        kbOpen = true
        how = 'assumed'
      }
      root.style.setProperty('--app-h', `${appH}px`)
      root.style.setProperty('--gap', `${appH - reported}px`)
      root.style.setProperty('--vv-top', `${vvTop}px`)
      // with no keyboard, sheets cover the whole app (iOS may under-report the visual viewport too)
      root.style.setProperty('--vv-height', `${visible}px`)
      root.style.setProperty('--kb', `${kb}px`)
      root.classList.toggle('kb-open', kbOpen)
      if (debug)
        debug.textContent = `screen ${screen.width}×${screen.height} · inner ${window.innerWidth}×${reported}\nvv ${vv ? `${Math.round(vv.width)}×${Math.round(vvH)} top ${Math.round(vvTop)}` : 'none'} · app ${appH}\nkeyboard ${kb} (${how}) · typing ${typing()} · standalone ${iosStandalone}`
    })
  }
  // the keyboard comes and goes with focus; check again once it has finished moving
  const later = () => {
    update()
    setTimeout(update, 350)
  }
  document.addEventListener('focusin', later)
  document.addEventListener('focusout', later)
  vv?.addEventListener('resize', update)
  vv?.addEventListener('scroll', update)
  window.addEventListener('resize', update)
  window.addEventListener('orientationchange', () => setTimeout(update, 300))
  window.addEventListener('pageshow', update)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && update())
  update()
}
