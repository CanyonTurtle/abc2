import { formatDistanceToNow } from 'date-fns'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { LookFields } from '../components/Appearance'
import { ReminderPicker } from '../components/Reminders'
import { Modal } from '../components/ui'
import { preloadGoogle } from '../lib/google'
import { addGoogleAccount, clientIdOf, removeGoogleSpace, syncAll, useSyncStatus, type AddedSpace } from '../lib/sync'
import { exportData, hasDemo, useStore, type Data } from '../store'
import { ImportContacts } from '../components/ImportContacts'
import { buildInfo, checkForUpdates } from '../components/PwaStatus'
import type { Space } from '../types'

const SETUP_GUIDE = 'https://github.com/CanyonTurtle/abc2#google-calendar-sync-setup'

export function Settings() {
  return (
    <div className="screen settings">
      <header className="screen-head">
        <div>
          <h1>Settings</h1>
          <div className="muted">Spaces &amp; sync, reminders and your data</div>
        </div>
      </header>
      <div className="settings-grid">
        <SpacesCard />
        <RemindersCard />
        <DataCard />
      </div>
    </div>
  )
}

function SpacesCard() {
  const spaces = useStore((s) => s.spaces)
  const defaultSpace = useStore((s) => s.defaultSpace)
  const setDefaultSpace = useStore((s) => s.setDefaultSpace)
  const calExport = useStore((s) => s.calExport)
  const setCalExport = useStore((s) => s.setCalExport)
  const gcal = useStore((s) => s.gcal)
  const setGcal = useStore((s) => s.setGcal)
  const clientId = useStore((s) => clientIdOf(s))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [setup, setSetup] = useState<AddedSpace | null>(null)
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

  return (
    <section className="card gcal-card">
      <h3>
        <span>
          <span aria-hidden>🗂️</span> Spaces &amp; sync
        </span>
      </h3>
      <p className="muted small">
        Each Google account you add is a <strong>space</strong>: its records sync through that account's Google Drive (a hidden
        app folder) and its events and tasks go to a <strong>Casebook</strong> calendar there, with reminders. Sign in to an
        account you share with someone to share a space; keep private things in your own. Every record shows which space it's in.
      </p>

      <ul className="space-list">
        {spaces.map((sp) => (
          <SpaceRow key={sp.id} space={sp} isDefault={sp.id === defaultSpace} onDefault={() => setDefaultSpace(sp.id)} onError={setErr} />
        ))}
      </ul>

      <div className="stack">
        <button className="btn primary" disabled={!clientId || busy} onClick={() => run(async () => setSetup(await addGoogleAccount()))}>
          ＋ Add Google account
        </button>
        {clientId && (
          <button className="link-btn small" disabled={busy} onClick={() => run(() => addGoogleAccount({ redirect: true }))}>
            Trouble with the pop-up? Sign in with a full-page redirect
          </button>
        )}
      </div>
      {err && <div className="form-error small">{err}</div>}

      {spaces.some((x) => x.calendar) && (
        <div className="row wrap gcal-options">
          <label>
            Calendars show the next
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
      )}

      <details className="goal-config" open={showAdvanced} onToggle={(e) => setShowAdvanced((e.target as HTMLDetailsElement).open)}>
        <summary>Google OAuth client ID {clientId ? '✓' : '(required)'}</summary>
        <p className="muted small">
          Sync needs a free OAuth client ID from your own Google Cloud project, with the Google Calendar API and Google Drive API
          enabled. <a href={SETUP_GUIDE} target="_blank" rel="noreferrer">Setup guide</a>.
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

      {setup && <SpaceSetup added={setup} onClose={() => setSetup(null)} />}
    </section>
  )
}

function SpaceRow({ space, isDefault, onDefault, onError }: { space: Space; isDefault: boolean; onDefault: () => void; onError: (m: string) => void }) {
  const patchSpace = useStore((s) => s.patchSpace)
  const st = useSyncStatus((s) => s.spaces[space.id])
  const [editing, setEditing] = useState(false)
  const google = space.kind === 'google'

  const line = () => {
    if (!google) return 'Only on this device'
    if (!st) return space.email
    if (st.state === 'syncing') return 'Syncing…'
    if (st.state === 'needs-auth') return st.message ?? `Sign-in expired. ${st.pending ? `${st.pending} change${st.pending === 1 ? '' : 's'} waiting.` : ''}`
    if (st.state === 'offline') return `Offline · ${st.pending} waiting`
    if (st.state === 'error') return `Sync failed: ${st.message}`
    const last = [space.lastDataSync, space.lastCalSync].filter(Boolean).sort().pop()
    return st.pending ? `${st.pending} change${st.pending === 1 ? '' : 's'} waiting` : last ? `Up to date · ${formatDistanceToNow(new Date(last!), { addSuffix: true })}` : 'Not synced yet'
  }

  return (
    <li className="space-row" style={{ '--c': space.color } as CSSProperties}>
      <div className="space-main">
        <button className="space-icon" onClick={() => setEditing(true)} aria-label={`Edit ${space.name}`}>
          {space.icon}
        </button>
        <div className="space-text">
          <strong>
            {space.name} {space.shared && <span className="pill">shared</span>} {isDefault && <span className="pill default-pill">default</span>}
          </strong>
          <span className="muted small">{google ? `${space.email} · ${line()}` : line()}</span>
        </div>
        {google && (
          <button
            className={'btn small' + (st?.state === 'needs-auth' ? ' primary' : '')}
            disabled={st?.state === 'syncing'}
            onClick={() => syncAll(true).catch((e: Error) => onError(e.message))}
          >
            {st?.state === 'needs-auth' ? 'Sign in & sync' : 'Sync'}
          </button>
        )}
      </div>
      <div className="space-options">
        {!isDefault && (
          <button className="link-btn small" onClick={onDefault}>
            Make default
          </button>
        )}
        {google && (
          <>
            <label className="check small">
              <input type="checkbox" checked={space.drive} onChange={(e) => patchSpace(space.id, { drive: e.target.checked })} />
              Sync records
            </label>
            <label className="check small">
              <input type="checkbox" checked={space.calendar} onChange={(e) => patchSpace(space.id, { calendar: e.target.checked })} />
              Calendar
            </label>
            <label className="check small" title="Used by more than one person: calendar entries leave out private notes and links">
              <input type="checkbox" checked={!!space.shared} onChange={(e) => patchSpace(space.id, { shared: e.target.checked })} />
              Shared
            </label>
          </>
        )}
        <button className="link-btn small" onClick={() => setEditing(true)}>
          Edit
        </button>
      </div>
      {google && space.calendar && !space.drive && (
        <p className="muted small space-hint">
          Turn on <strong>Sync records</strong> so every device (and the browser vs. the Home Screen app) shares one Casebook calendar for this account.
        </p>
      )}
      {editing && <SpaceEditor space={space} onClose={() => setEditing(false)} />}
    </li>
  )
}

function SpaceEditor({ space, onClose }: { space: Space; onClose: () => void }) {
  const patchSpace = useStore((s) => s.patchSpace)
  const counts = useStore((s) => countIn(s, space.id))
  const [name, setName] = useState(space.name)
  return (
    <Modal
      title={`${space.icon} ${space.name}`}
      onClose={onClose}
      footer={
        <>
          {space.kind === 'google' && (
            <button
              className="btn danger ghost"
              onClick={() => {
                const keep = confirm(
                  `Remove ${space.name} (${space.email}) from this device?\n\nOK: keep a copy of its ${counts} records on this device only.\nCancel: choose whether to remove them.`,
                )
                if (keep) removeGoogleSpace(space.id, true)
                else if (confirm(`Remove ${space.name} and its ${counts} records from this device? They stay in that Google account.`)) removeGoogleSpace(space.id, false)
                else return
                onClose()
              }}
            >
              Remove from this device
            </button>
          )}
          <span className="spacer" />
          <button
            className="btn primary"
            onClick={() => {
              if (name.trim()) patchSpace(space.id, { name: name.trim() })
              onClose()
            }}
          >
            Done
          </button>
        </>
      }
    >
      <div className="form">
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Family, Me" />
        </label>
        <LookFields icon={space.icon} color={space.color} onChange={(p) => patchSpace(space.id, { ...(p.icon && { icon: p.icon }), ...(p.color && { color: p.color }) })} />
        <p className="muted small">
          {counts} record{counts === 1 ? '' : 's'} in this space.
          {space.kind === 'google' && ' The name, icon, color and “shared” setting sync to everyone using this account.'}
        </p>
      </div>
    </Modal>
  )
}

/** Shown right after adding an account: name it, mark it shared, optionally move device-only records into it. */
function SpaceSetup({ added, onClose }: { added: AddedSpace; onClose: () => void }) {
  const patchSpace = useStore((s) => s.patchSpace)
  const adoptLocalRecords = useStore((s) => s.adoptLocalRecords)
  const setDefaultSpace = useStore((s) => s.setDefaultSpace)
  const space = useStore((s) => s.spaces.find((x) => x.id === added.space.id)) ?? added.space
  const [name, setName] = useState(space.name)
  const [adopt, setAdopt] = useState(added.localCount > 0 && !added.existing)
  const [makeDefault, setMakeDefault] = useState(useStore.getState().defaultSpace === space.id || added.existing)
  const demo = useStore(hasDemo)
  const setDemo = useStore((s) => s.setDemo)
  const [clearDemo, setClearDemo] = useState(demo)

  const done = () => {
    patchSpace(space.id, { name: name.trim() || space.name })
    if (clearDemo && demo) setDemo(false)
    if (adopt && added.localCount > 0 && !added.existing) adoptLocalRecords(space.id)
    if (makeDefault) setDefaultSpace(space.id)
    onClose()
    void syncAll(false)
  }

  return (
    <Modal
      title={added.existing ? `Joined ${space.icon} ${space.name}` : 'New space'}
      onClose={done}
      footer={
        <>
          <span className="spacer" />
          <button className="btn primary" onClick={done}>
            Done
          </button>
        </>
      }
    >
      <div className="form">
        {added.existing ? (
          <p>
            <strong>{space.email}</strong> already has a Casebook space. Its records will sync to this device. Anything you
            put in it is visible to everyone who uses this account.
          </p>
        ) : (
          <p className="muted small">
            Records in this space sync through <strong>{space.email}</strong>.
            {!space.drive && ' Record sync is off because the Google Drive API isn’t enabled yet; the calendar still works. Turn on “Sync records” after enabling it.'}
          </p>
        )}
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Family, Me" />
        </label>
        <LookFields icon={space.icon} color={space.color} onChange={(p) => patchSpace(space.id, { ...(p.icon && { icon: p.icon }), ...(p.color && { color: p.color }) })} />
        <label className="check">
          <input type="checkbox" checked={!!space.shared} onChange={(e) => patchSpace(space.id, { shared: e.target.checked })} />
          Shared with someone (e.g. a family account): keep private notes and links out of its calendar
        </label>
        <label className="check">
          <input type="checkbox" checked={makeDefault} onChange={(e) => setMakeDefault(e.target.checked)} />
          Put new records here by default
        </label>
        {demo && (
          <label className="check">
            <input type="checkbox" checked={clearDemo} onChange={(e) => setClearDemo(e.target.checked)} />
            Remove the demo data from this device
          </label>
        )}
        {added.localCount > 0 && !added.existing && (
          <label className="check">
            <input type="checkbox" checked={adopt} onChange={(e) => setAdopt(e.target.checked)} />
            Move my {added.localCount} records that are only on this device into this space
          </label>
        )}
      </div>
    </Modal>
  )
}

function countIn(s: Data, spaceId: string) {
  return (['entities', 'events', 'notes', 'links', 'goalLogs'] as const).reduce(
    (n, col) => n + (s[col] as { space?: string }[]).filter((r) => (r.space ?? 'local') === spaceId).length,
    0,
  )
}

function RemindersCard() {
  const notify = useStore((s) => s.notify)
  const setNotify = useStore((s) => s.setNotify)
  const calExport = useStore((s) => s.calExport)
  const setCalExport = useStore((s) => s.setCalExport)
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
      <label className="check">
        <input
          type="checkbox"
          checked={calExport.occasions !== false}
          onChange={(e) => setCalExport({ occasions: e.target.checked })}
        />
        Put birthdays &amp; important dates on the calendar (reminder the day before)
      </label>
    </section>
  )
}

function DataCard() {
  const importData = useStore((s) => s.importData)
  const demo = useStore(hasDemo)
  const setDemo = useStore((s) => s.setDemo)
  const imports = useStore((s) => s.imports)
  const removeBatch = useStore((s) => s.removeBatch)
  const [importing, setImporting] = useState(false)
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
        Every device keeps a full copy. Records in a Google space are also saved in that account's Drive;
        records in “This device” are only here, so export a backup now and then.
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
        <button className="btn" onClick={() => setImporting(true)}>
          👥 Import contacts (.vcf)…
        </button>
        <label className="check">
          <input
            type="checkbox"
            checked={demo}
            onChange={(e) => (e.target.checked || confirm('Remove all the demo records?')) && setDemo(e.target.checked)}
          />
          Demo data (example people, events, tasks and goals, kept on this device only)
        </label>
        <button className="btn danger ghost" onClick={() => confirm('Erase ALL data? This cannot be undone.') && clearAll()}>
          Start fresh (erase everything)
        </button>
        {msg && <div className="small">{msg}</div>}
      </div>
      {imports.length > 0 && (
        <>
          <div className="label">Imports on this device</div>
          <ul className="imports-list">
            {imports.map((b) => (
              <li key={b.id}>
                <span className="grow">
                  {b.name}
                  <span className="muted small">
                    {' '}
                    · {new Date(b.at).toLocaleDateString()} · {b.added} added{b.updated ? `, ${b.updated} updated` : ''}
                  </span>
                </span>
                <button
                  className="btn small ghost"
                  onClick={() =>
                    confirm(`Remove the ${b.added} people this import added (and their notes and links)? People it updated keep their changes.`) &&
                    removeBatch(b.id)
                  }
                >
                  Undo
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {importing && <ImportContacts onClose={() => setImporting(false)} />}
      <AppVersion />
    </section>
  )
}

function AppVersion() {
  const [msg, setMsg] = useState('')
  const { id, time } = buildInfo()
  return (
    <p className="muted small app-version">
      Version {id} · {new Date(time).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} ·{' '}
      <button
        className="link-btn small"
        onClick={async () => {
          setMsg('Checking…')
          setMsg((await checkForUpdates()) ? 'A new version is out: tap Reload below.' : 'You’re up to date.')
        }}
      >
        Check for updates
      </button>
      {msg && <span> · {msg}</span>}
    </p>
  )
}
