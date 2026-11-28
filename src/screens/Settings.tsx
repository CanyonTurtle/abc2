import { formatDistanceToNow } from 'date-fns'
import { useEffect, useRef, useState } from 'react'
import { ReminderPicker } from '../components/Reminders'
import { preloadGoogle } from '../lib/google'
import { clientIdOf, connectGoogle, disconnectGoogle, syncNow, useSyncStatus } from '../lib/gcalSync'
import { exportData, useStore, type Data } from '../store'

const SETUP_GUIDE = 'https://github.com/CanyonTurtle/abc2#google-calendar-sync-setup'

export function Settings() {
  return (
    <div className="screen settings">
      <header className="screen-head">
        <div>
          <h1>Settings</h1>
          <div className="muted">Calendar sync, reminders and your data</div>
        </div>
      </header>
      <div className="settings-grid">
        <GoogleCalendarCard />
        <RemindersCard />
        <DataCard />
      </div>
    </div>
  )
}

function GoogleCalendarCard() {
  const gcal = useStore((s) => s.gcal)
  const setGcal = useStore((s) => s.setGcal)
  const calExport = useStore((s) => s.calExport)
  const setCalExport = useStore((s) => s.setCalExport)
  const clientId = useStore((s) => clientIdOf(s))
  const status = useSyncStatus()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [showAdvanced, setShowAdvanced] = useState(!clientId)
  const [draftId, setDraftId] = useState(gcal.clientId)

  useEffect(() => {
    if (clientId) preloadGoogle() // so a tap can open Google's sign-in straight away
  }, [clientId])

  const run = async (fn: () => Promise<unknown>) => {
    setErr('')
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      const m = (e as Error).message
      setErr(m === 'popup_blocked' ? 'The sign-in window was blocked. Try “Sign in with a full-page redirect” below.' : m)
    } finally {
      setBusy(false)
    }
  }

  const statusLine = () => {
    if (status.state === 'syncing') return status.progress?.total ? `Syncing ${status.progress.done}/${status.progress.total}…` : 'Syncing…'
    if (status.state === 'needs-auth') return `Google sign-in expired (it lasts about an hour). ${status.pending ? `${status.pending} change${status.pending === 1 ? '' : 's'} waiting.` : ''}`
    if (status.state === 'offline') return `Offline. ${status.pending} change${status.pending === 1 ? '' : 's'} will sync when you're back online.`
    if (status.state === 'error') return `Last sync failed: ${status.message}`
    if (status.pending) return `${status.pending} change${status.pending === 1 ? '' : 's'} waiting`
    return gcal.lastSync ? `Up to date · synced ${formatDistanceToNow(new Date(gcal.lastSync), { addSuffix: true })}` : 'Not synced yet'
  }

  return (
    <section className="card gcal-card">
      <h3>
        <span>
          <span aria-hidden>📆</span> Google Calendar
        </span>
        {gcal.connected && <span className={'pill sync-pill ' + status.state}>{status.state === 'idle' && !status.pending ? 'Synced' : status.state === 'syncing' ? 'Syncing' : 'Action needed'}</span>}
      </h3>
      <p className="muted small">
        Casebook keeps a <strong>Casebook</strong> calendar in your Google account up to date with your events and tasks,
        including their reminders. Notifications then come from Google Calendar on your phone, even when Casebook is closed.
        Casebook can only see and change the calendar it creates.
      </p>

      {gcal.connected ? (
        <>
          <div className="gcal-status">
            <div>
              <strong>{gcal.email ?? 'Connected'}</strong>
              <div className="muted small">{statusLine()}</div>
            </div>
            <button className={'btn' + (status.state === 'needs-auth' ? ' primary' : '')} disabled={busy || status.state === 'syncing'} onClick={() => run(() => syncNow(true))}>
              {status.state === 'needs-auth' ? 'Sign in & sync' : 'Sync now'}
            </button>
          </div>
          <div className="row wrap gcal-options">
            <label>
              Sync the next
              <select value={calExport.daysAhead} onChange={(e) => setCalExport({ daysAhead: Number(e.target.value) })}>
                {[14, 30, 60, 90, 180, 365].map((d) => (
                  <option key={d} value={d}>
                    {d} days
                  </option>
                ))}
              </select>
            </label>
            <label className="check">
              <input type="checkbox" checked={calExport.includeTasks} onChange={(e) => setCalExport({ includeTasks: e.target.checked })} />
              Include tasks
            </label>
          </div>
          <div className="row wrap">
            <button className="btn ghost small" onClick={() => run(() => disconnectGoogle())}>
              Disconnect
            </button>
            <button
              className="btn danger ghost small"
              disabled={busy}
              onClick={() =>
                confirm('Disconnect and delete the Casebook calendar from your Google account? Your Casebook data is not affected.') &&
                run(async () => {
                  await syncNow(true).catch(() => {}) // ensures a fresh sign-in for the delete
                  await disconnectGoogle({ deleteCalendar: true })
                })
              }
            >
              Disconnect & delete calendar
            </button>
          </div>
        </>
      ) : (
        <div className="stack">
          <button className="btn primary" disabled={!clientId || busy} onClick={() => run(() => connectGoogle())}>
            Connect Google Calendar
          </button>
          {clientId && (
            <button className="link-btn small" disabled={busy} onClick={() => run(() => connectGoogle({ redirect: true }))}>
              Trouble with the pop-up? Sign in with a full-page redirect
            </button>
          )}
        </div>
      )}
      {err && <div className="form-error small">{err}</div>}

      <details className="goal-config" open={showAdvanced} onToggle={(e) => setShowAdvanced((e.target as HTMLDetailsElement).open)}>
        <summary>Google OAuth client ID {clientId ? '✓' : '(required)'}</summary>
        <p className="muted small">
          Sync needs a free OAuth client ID from your own Google Cloud project. <a href={SETUP_GUIDE} target="_blank" rel="noreferrer">Setup guide (5–10 min)</a>.
        </p>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            setGcal({ clientId: draftId.trim() })
          }}
        >
          <input
            placeholder={import.meta.env.VITE_GOOGLE_CLIENT_ID ? 'Using the built-in client ID' : '1234…-abc.apps.googleusercontent.com'}
            value={draftId}
            onChange={(e) => setDraftId(e.target.value)}
            spellCheck={false}
            autoCapitalize="off"
          />
          <button className="btn" disabled={draftId.trim() === gcal.clientId}>
            Save
          </button>
        </form>
        <p className="muted small">
          Authorized JavaScript origin and redirect URI to register: <code>{location.origin}</code> and{' '}
          <code>{`${location.origin}${import.meta.env.BASE_URL}`}</code>
        </p>
      </details>
    </section>
  )
}

function RemindersCard() {
  const notify = useStore((s) => s.notify)
  const setNotify = useStore((s) => s.setNotify)
  return (
    <section className="card">
      <h3>
        <span>
          <span aria-hidden>🔔</span> Default reminders
        </span>
      </h3>
      <p className="muted small">Used by events and tasks that don't set their own. Change any item's reminders in its editor.</p>
      <ReminderPicker title="Events" value={notify.defaultEvent} onChange={(v) => setNotify({ defaultEvent: v ?? [] })} allDayTime={notify.allDayTime} />
      <ReminderPicker title="Tasks" value={notify.defaultTask} onChange={(v) => setNotify({ defaultTask: v ?? [] })} allDayTime={notify.allDayTime} />
      <div className="row wrap" style={{ marginTop: 12 }}>
        <label className="stack-label">
          Time for all-day events &amp; “any time” tasks
          <input type="time" value={notify.allDayTime} onChange={(e) => e.target.value && setNotify({ allDayTime: e.target.value })} />
        </label>
      </div>
      <p className="muted small">
        Any-time tasks remind at this time on their day; all-day events remind at this time the day before.
      </p>
      <label className="check">
        <input type="checkbox" checked={notify.showDetails} onChange={(e) => setNotify({ showDetails: e.target.checked })} />
        Put pinned notes &amp; birthdays in calendar event details
      </label>
    </section>
  )
}

function DataCard() {
  const importData = useStore((s) => s.importData)
  const resetDemo = useStore((s) => s.resetDemo)
  const clearAll = useStore((s) => s.clearAll)
  const fileRef = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')

  const download = () => {
    const blob = new Blob([JSON.stringify(exportData(), null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `casebook-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <section className="card">
      <h3>
        <span>
          <span aria-hidden>💾</span> Your data
        </span>
      </h3>
      <p className="muted small">
        Everything is stored on this device. Export a backup regularly, or to move to another device.
      </p>
      <div className="stack">
        <button className="btn" onClick={download}>
          ⬇ Export backup (JSON)
        </button>
        <button className="btn" onClick={() => fileRef.current?.click()}>
          ⬆ Import backup…
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (!f) return
            try {
              const d = JSON.parse(await f.text()) as Data
              if (!Array.isArray(d.entities) || !Array.isArray(d.types)) throw new Error('bad file')
              if (confirm('Replace all current data with this backup?')) {
                importData(d)
                setMsg('Imported ✓')
              }
            } catch {
              setMsg('That file is not a Casebook backup.')
            }
            e.target.value = ''
          }}
        />
        <button className="btn ghost" onClick={() => confirm('Replace everything with demo data?') && resetDemo()}>
          Load demo data
        </button>
        <button className="btn danger ghost" onClick={() => confirm('Erase ALL data? This cannot be undone.') && clearAll()}>
          Start fresh (erase everything)
        </button>
        {msg && <div className="small">{msg}</div>}
      </div>
    </section>
  )
}
