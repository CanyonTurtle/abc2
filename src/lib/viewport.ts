/**
 * Track the *visual* viewport (the part of the screen not covered by the on-screen keyboard)
 * and expose it to CSS so fixed-position sheets can sit right on top of the keyboard:
 *
 *   --vv-top     offset of the visible area from the top of the layout viewport
 *   --vv-height  height of the visible area
 *   --kb         height of the keyboard (0 when closed)
 *   html.kb-open when a keyboard is showing
 *
 * On iOS (and Android Chrome with interactive-widget=resizes-visual) the keyboard shrinks only
 * the visual viewport, so `position: fixed; bottom: 0` ends up hidden behind it.
 */
export function initViewport() {
  const vv = window.visualViewport
  if (!vv) return
  const root = document.documentElement
  let raf = 0
  const update = () => {
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(() => {
      const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
      root.style.setProperty('--vv-top', `${vv.offsetTop}px`)
      root.style.setProperty('--vv-height', `${vv.height}px`)
      root.style.setProperty('--kb', `${kb}px`)
      root.classList.toggle('kb-open', kb > 80)
    })
  }
  vv.addEventListener('resize', update)
  vv.addEventListener('scroll', update)
  update()
}
