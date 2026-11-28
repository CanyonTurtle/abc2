import { useEffect, useState } from 'react'
import { registerSW } from 'virtual:pwa-register'

type UpdateFn = (reload?: boolean) => Promise<void>

let updateSW: UpdateFn | null = null
let registration: ServiceWorkerRegistration | undefined
const listeners = new Set<(s: { needRefresh: boolean; offlineReady: boolean }) => void>()
let state = { needRefresh: false, offlineReady: false }
const emit = (patch: Partial<typeof state>) => {
  state = { ...state, ...patch }
  listeners.forEach((l) => l(state))
}

/** Register the service worker once, as early as possible. */
export function initPwa() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return
  updateSW = registerSW({
    immediate: true,
    onNeedRefresh: () => emit({ needRefresh: true }),
    onOfflineReady: () => emit({ offlineReady: true }),
    onRegisteredSW: (_url, reg) => {
      if (!reg) return
      registration = reg
      // Look for a new deploy whenever the app comes back to the foreground: a Home Screen app on
      // iPhone resumes rather than restarting (and its timers stop in the background), so a check
      // only at launch would rarely run. At most once a minute.
      let last = 0
      const check = () => {
        if (Date.now() - last < 60_000 || !navigator.onLine) return
        last = Date.now()
        reg.update().catch(() => {})
        void checkVersion(reg)
      }
      document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check())
      window.addEventListener('focus', check)
      window.addEventListener('online', check)
      window.addEventListener('pageshow', check)
      setInterval(check, 15 * 60 * 1000)
    },
  })
  // Ask the browser not to evict our localStorage/IndexedDB under storage pressure.
  navigator.storage?.persist?.().catch(() => {})
}

/**
 * GitHub Pages caches every file for ~10 minutes (and Safari can be lazy about service-worker
 * updates), so also ask for version.json with a cache-busting query and no-store. If the deployed
 * build differs from this one, offer the reload even if the service worker hasn't caught up.
 */
async function checkVersion(reg: ServiceWorkerRegistration): Promise<boolean> {
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!r.ok) return false
    const { build } = (await r.json()) as { build?: string }
    if (!build || build === __BUILD_ID__) return false
    // give the service worker a moment to find the new version too, so Reload can take the fast path
    await reg.update().catch(() => {})
    setTimeout(() => emit({ needRefresh: true }), reg.installing ? 4000 : 0)
    return true
  } catch {
    return false // offline or blocked: try again next time
  }
}

/** Settings → "Check for updates": true if a newer version is out (the Reload prompt then shows). */
export async function checkForUpdates(): Promise<boolean> {
  if (!registration) return false
  registration.update().catch(() => {})
  return checkVersion(registration)
}

/**
 * Switch to the new version: let a waiting service worker take over; if none is ready (its update was
 * served stale), drop the cached app and load it fresh from the network.
 */
async function reloadToNewVersion() {
  if (registration?.waiting && updateSW) return updateSW(true)
  try {
    const regs = await navigator.serviceWorker.getRegistrations()
    await Promise.all(regs.map((r) => r.unregister()))
    const keys = await caches.keys()
    await Promise.all(keys.map((k) => caches.delete(k)))
  } finally {
    location.reload()
  }
}

/** Shown in Settings: which build is running. */
export const buildInfo = () => ({ id: __BUILD_ID__, time: __BUILD_TIME__ })

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}

export function PwaStatus() {
  const online = useOnline()
  const [s, setS] = useState(state)
  useEffect(() => {
    listeners.add(setS)
    return () => void listeners.delete(setS)
  }, [])
  useEffect(() => {
    if (!s.offlineReady) return
    const t = setTimeout(() => emit({ offlineReady: false }), 5000)
    return () => clearTimeout(t)
  }, [s.offlineReady])

  return (
    <>
      {!online && <div className="offline-pill">Offline · changes are saved on this device</div>}
      {(s.needRefresh || s.offlineReady) && (
        <div className="toast" role="status">
          {s.needRefresh ? (
            <>
              <span>A new version is available.</span>
              <button className="btn small primary" onClick={() => void reloadToNewVersion()}>
                Reload
              </button>
              <button className="icon-btn" onClick={() => emit({ needRefresh: false })} aria-label="Dismiss">
                ✕
              </button>
            </>
          ) : (
            <span>✓ Ready to work offline</span>
          )}
        </div>
      )}
    </>
  )
}
