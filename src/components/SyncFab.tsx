import { useEffect, useState } from 'react'
import { overallStatus, syncAll, useSyncStatus } from '../lib/sync'
import { useStore } from '../store'

/**
 * Sync only asks for attention when something's off: a Google sign-in to renew, a failed sync, or
 * changes that have been waiting more than a few seconds (normal edits sync within ~3 s, so those
 * never show it). Floats over every screen; tap to sync now.
 */
export function SyncFab() {
  const spaces = useStore((s) => s.spaces)
  const status = useSyncStatus((s) => s.spaces)
  const [err, setErr] = useState('')
  const { worst, pending, any } = overallStatus(spaces, status)
  const st = worst?.st.state
  const urgent = st === 'needs-auth' || st === 'error'
  const waiting = pending > 0 && st !== 'offline'
  // changes waiting only count once they've waited a while
  const [stale, setStale] = useState(false)
  useEffect(() => {
    if (!waiting) return setStale(false)
    const t = setTimeout(() => setStale(true), 8000)
    return () => clearTimeout(t)
  }, [waiting])
  if (!any || !worst || !(urgent || (waiting && stale) || (st === 'syncing' && stale))) return null
  const who = spaces.filter((x) => x.kind === 'google').length > 1 ? ` ${worst.space.icon}` : ''
  const label =
    st === 'syncing' ? 'Syncing…' : st === 'needs-auth' ? `Sign in to sync${who}` : st === 'error' ? 'Sync failed · retry' : `${pending} not synced`
  return (
    <button
      className={'sync-fab ' + st + (urgent ? ' urgent' : '')}
      title={err || worst.st.message || label}
      aria-label={label}
      disabled={st === 'syncing'}
      onClick={() => {
        setErr('')
        syncAll(true).catch((e: Error) => setErr(e.message))
      }}
    >
      <span aria-hidden className={st === 'syncing' ? 'spin' : ''}>
        {st === 'error' ? '⚠️' : st === 'syncing' ? '⟳' : '☁️'}
      </span>
      <span>{label}</span>
    </button>
  )
}
