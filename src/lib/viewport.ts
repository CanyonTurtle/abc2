/**
 * Track the screen area the app can use and expose it to CSS.
 *
 *   --app-h      full height of the app (see "short viewport" below)
 *   --gap        how much shorter than that iOS claims the viewport is (0 normally)
 *   --vv-top     offset of the visible area from the top of the layout viewport
 *   --vv-height  height of the visible area (above the keyboard while it's open)
 *   --kb         height of the keyboard (0 when closed)
 *   html.kb-open        a keyboard is showing
 *   html.ios-standalone running as a Home Screen app on iPhone/iPad
 *
 * Sheets (.modal-backdrop) cover exactly --vv-top … --vv-top + --vv-height, so they always end above
 * the keyboard. `npm run check:phone` replays each behaviour below; run it after touching this file.
 *
 * What browsers do (when one surprises us, the readout in Settings → About shows its numbers):
 *
 * 1. Safari, and Android Chrome with interactive-widget=resizes-visual: the keyboard shrinks only
 *    the visual viewport. innerHeight stays; visualViewport.height drops by the keyboard, and
 *    offsetTop may move if the browser pans to the field. Keyboard = innerHeight − vv.height − vv.offsetTop.
 *
 * 2. iOS 26 Home Screen app, short viewport: with viewport-fit=cover and the translucent status bar,
 *    WebKit often reports the viewport one status-bar height too short (100dvh, innerHeight and
 *    visualViewport all agree on the wrong number), sometimes correcting itself later. That left a
 *    strip below the tab bar and made the layout flutter. So there the height comes from the screen
 *    itself (portrait or landscape) and everything that spans the screen is sized from --app-h.
 *
 * 3. iOS 26 Home Screen app, keyboard (seen with the readout on an iPhone 17 Pro Max, Nov 2026):
 *    nothing reports the keyboard.
 *    innerHeight and vv.height stay at full height; iOS only slides the page up (vv.offsetTop, e.g.
 *    330) so the focused field clears the keyboard. While a text field is focused we assume a
 *    typical iPhone keyboard plus the ˄ ˅ ✓ bar above it (44% of the screen in portrait, 60% in
 *    landscape). The visible height is then screen − keyboard; the slide is already covered by
 *    --vv-top, so don't subtract it again (that squashed sheets to a sliver once).
 *    A keyboard measured as in (1) always wins over the assumption.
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
      // (1) a measured keyboard
      let kb = Math.max(0, reported - vvH - vvTop)
      let kbOpen = kb > (iosStandalone ? 150 : 80)
      let visible = kbOpen ? vvH : appH
      let how = kbOpen ? 'measured' : 'none'
      // (3) the Home Screen app on iPhone reports no keyboard: assume one while typing
      if (!kbOpen && iosStandalone && iPhone && typing()) {
        const landscape = window.innerWidth > window.innerHeight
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
