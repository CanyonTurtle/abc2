import { useEffect, useState } from 'react'
import { registerSW } from 'virtual:pwa-register'

type UpdateFn = (reload?: boolean) => Promise<void>

let updateSW: UpdateFn | null = null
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
      // check for a new deploy every hour while the app stays open
      if (reg) setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000)
    },
  })
  // Ask the browser not to evict our localStorage/IndexedDB under storage pressure.
  navigator.storage?.persist?.().catch(() => {})
}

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
              <button className="btn small primary" onClick={() => updateSW?.(true)}>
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
