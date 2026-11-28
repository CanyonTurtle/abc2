/**
 * Deep links into the app, safe to put anywhere (calendar descriptions, messages):
 *
 *   https://host/abc2/?open=%2F%3Fd%3D2026-11-28%26event%3Dev-44&t=%F0%9F%8F%80%20Coffee%20with%20Sam
 *
 * The in-app route travels percent-encoded in `open` (no "#", which some apps cut links at);
 * `t` is an optional human-readable title, shown if the link lands somewhere without the data.
 */

export const appBase = () => `${location.origin}${import.meta.env.BASE_URL}`

export function deepLink(route: string, title?: string): string {
  let url = `${appBase()}?open=${encodeURIComponent(route)}`
  if (title) url += `&t=${encodeURIComponent(title)}`
  return url
}

export interface DeepLink {
  route: string
  title: string | null
}

/** Read a deep link from a URL (current page by default). Only in-app routes are accepted. */
export function parseDeepLink(href = location.href): DeepLink | null {
  let u: URL
  try {
    u = new URL(href)
  } catch {
    return null
  }
  const route = u.searchParams.get('open')
  if (!route || !route.startsWith('/') || route.startsWith('//')) return null
  return { route, title: u.searchParams.get('t') }
}

/** Turn ?open=… into the app's hash route and tidy the address bar. Call before the router starts. */
export function applyDeepLink(link: DeepLink) {
  history.replaceState(null, '', `${location.pathname}#${link.route}`)
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

/**
 * Installed app (Chrome/Edge/Android): with `launch_handler: navigate-existing`, a link opened while
 * the app is running is delivered here instead of opening a new window.
 */
export function listenForLaunches() {
  const lq = (window as Window & { launchQueue?: { setConsumer: (cb: (p: { targetURL?: string }) => void) => void } }).launchQueue
  lq?.setConsumer((params) => {
    const link = params.targetURL ? parseDeepLink(params.targetURL) : null
    if (link) applyDeepLink(link)
  })
}
