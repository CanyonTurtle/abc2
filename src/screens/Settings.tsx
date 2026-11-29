import { DeviceOnlyPrompt, pairOf } from '../components/Spaces'
import { AppearanceSettings } from '../components/AppearanceSettings'
import { BEZELS, DEFAULT_APPEARANCE, DENSITIES, themeOf } from '../lib/theme'
import { DEBUG_KEY } from '../lib/viewport'
import { format, formatDistanceToNow } from 'date-fns'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { reminderLabel } from '../lib/calendarSync'
import { LookFields } from '../components/Appearance'
import { ReminderPicker } from '../components/Reminders'
import { Modal } from '../components/ui'
import { preloadGoogle } from '../lib/google'
import { addGoogleAccount, clientIdOf, removeGoogleSpace, syncAll, useSyncStatus, type AddedSpace } from '../lib/sync'
import { DEFAULT_PLANNER_HOURS, exportData, hasDemo, useStore, type Data } from '../store'
import { ImportContacts } from '../components/ImportContacts'
import { buildInfo, checkForUpdates } from '../components/PwaStatus'
import type { Space } from '../types'

const SETUP_GUIDE = 'https://github.com/CanyonTurtle/abc2#google-calendar-sync-setup'

type SectionKey = 'spaces' | 'calendar' | 'appearance' | 'types' | 'data' | 'google' | 'about'

function useWide() {
  const q = '(min-width: 900px)'
  const [wide, setWide] = useState(() => matchMedia(q).matches)
  useEffect(() => {
    const m = matchMedia(q)
    const on = () => setWide(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return wide
}

/** Settings: a menu of sections (a page each on phones; a sidebar on wide screens). */
export function Settings() {
  const { section } = useParams()
  const wide = useWide()
  const spaces = useStore((s) => s.spaces)
  const notify = useStore((s) => s.notify)
  const calExport = useStore((s) => s.calExport)
  const imports = useStore((s) => s.imports)
  const kinds = useStore((s) => s.eventKinds)
  const types = useStore((s) => s.types)
  const clientId = useStore((s) => clientIdOf(s))
  const status = useSyncStatus((s) => s.spaces)
  const google = spaces.filter((x) => x.kind === 'google')
  const appearance = useStore((s) => s.appearance) ?? DEFAULT_APPEARANCE
  const appearanceSub = [themeOf(appearance.theme).name, BEZELS.find((b) => b.id === appearance.bezel)?.name, DENSITIES.find((d) => d.id === appearance.density)?.name].join(' · ')
  const needsAttention = google.some((x) => status[x.id]?.state === 'error' || status[x.id]?.state === 'needs-auth')

  const sections: { key: SectionKey; icon: string; title: string; sub: string; alert?: boolean }[] = [
    {
      key: 'spaces',
      icon: '🗂️',
      title: 'Spaces & sync',
      sub: google.length ? `${google.length} Google account${google.length === 1 ? '' : 's'}${needsAttention ? ' · needs attention' : ''}` : 'This device only',
      alert: needsAttention,
    },
    {
      key: 'calendar',
      icon: '🔔',
      title: 'Calendar & reminders',
      sub: `${notify.defaultEvent.length ? reminderLabel(notify.defaultEvent[0]) : 'No reminder'} · next ${calExport.daysAhead} days`,
    },
    { key: 'appearance', icon: '🎨', title: 'Appearance', sub: appearanceSub },
    { key: 'types', icon: '🧩', title: 'Types & event kinds', sub: `${types.length} types · ${kinds.length} event kinds` },
    { key: 'data', icon: '💾', title: 'Import & backup', sub: imports.length ? `${imports.length} import${imports.length === 1 ? '' : 's'} · backup · demo` : 'Contacts, backup, demo data' },
    { key: 'google', icon: '🔑', title: 'Google setup', sub: clientId ? 'Client ID set' : 'Needed to sync', alert: !clientId },
    { key: 'about', icon: 'ℹ️', title: 'About', sub: `Version ${buildInfo().id.split('-')[0]}` },
  ]
  const active = (section as SectionKey | undefined) ?? (wide ? 'spaces' : undefined)
  const cur = sections.find((x) => x.key === active)

  return (
    <div className={'screen settings' + (active ? ' has-section' : '')}>
      {!wide && cur ? (
        <>
          <div className="crumbs">
            <Link to="/settings">← Settings</Link>
          </div>
          <h1 className="settings-title">
            {cur.icon} {cur.title}
          </h1>
        </>
      ) : (
        <h1 className="settings-title">Settings</h1>
      )}
      <div className="settings-layout">
        {(wide || !cur) && (
          <nav className="settings-menu card" aria-label="Settings sections">
            {sections.map((x) => (
              <Link key={x.key} to={`/settings/${x.key}`} className={'settings-link' + (x.key === active ? ' sel' : '')}>
                <span className="settings-link-icon" aria-hidden>
                  {x.icon}
                </span>
                <span className="grow">
                  <span className="settings-link-title">{x.title}</span>
                  <span className={'muted small settings-link-sub' + (x.alert ? ' alert' : '')}>{x.sub}</span>
                </span>
                <span className="muted" aria-hidden>
                  ›
                </span>
              </Link>
            ))}
          </nav>
        )}
        {cur && (
          <div className="settings-pane">
            {wide && (
              <h2 className="settings-pane-title">
                {cur.icon} {cur.title}
              </h2>
            )}
            {active === 'spaces' && <SpacesCard />}
            {active === 'calendar' && <CalendarCard />}
            {active === 'appearance' && <AppearanceSettings />}
            {active === 'types' && <TypesCard />}
            {active === 'data' && <DataCard />}
            {active === 'google' && <GoogleCard />}
            {active === 'about' && <AboutCard />}
          </div>
        )}
      </div>
    </div>
  )
}

/** A titled block within a section; every section is a stack of these. */
function Group({ title, hint, children, danger }: { title: string; hint?: ReactNode; children: ReactNode; danger?: boolean }) {
  return (
    <section className={'card settings-group' + (danger ? ' danger-zone' : '')}>
      <h3>{title}</h3>
      {hint && <p className="muted small">{hint}</p>}
      {children}
    </section>
  )
}

function SpacesCard() {
  const spaces = useStore((s) => s.spaces)
  const defaultSpace = useStore((s) => s.defaultSpace)
  const setDefaultSpace = useStore((s) => s.setDefaultSpace)
  const clientId = useStore((s) => clientIdOf(s))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [setup, setSetup] = useState<AddedSpace | null>(null)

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

  const pair = pairOf(spaces)
  return (
    <>
    <DeviceOnlyPrompt />
    {pair && (
      <Group title="Shared and private" hint="New records go where your last one went; switch with the 👥 / 🔒 toggle on any record.">
        <ul className="plain-list space-roles">
          <li>
            👥 <b>Shared</b> <span className="muted small">· {pair.shared.name}{pair.shared.email ? ` (${pair.shared.email})` : ''}: both of you see these</span>
          </li>
          <li>
            🔒 <b>Just me</b> <span className="muted small">· {pair.mine.name}{pair.mine.email ? ` (${pair.mine.email})` : ''}: only you; marked 🔒 in lists</span>
          </li>
        </ul>
      </Group>
    )}
    <Group
      title={pair ? 'Accounts' : 'Your spaces'}
      hint={
        <>
          Each Google account you add is a <strong>space</strong>: its records sync through that account’s Drive, and its events
          and tasks go to a <strong>Casebook</strong> calendar there. Add an account you share with someone to share a space; keep
          private things in your own.
        </>
      }
    >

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
      {!clientId && (
        <p className="small">
          To add an account, first set up <Link to="/settings/google">Google setup</Link>.
        </p>
      )}
      {setup && <SpaceSetup added={setup} onClose={() => setSetup(null)} />}
    </Group>
    </>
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

function CalendarCard() {
  const notify = useStore((s) => s.notify)
  const setNotify = useStore((s) => s.setNotify)
  const calExport = useStore((s) => s.calExport)
  const setCalExport = useStore((s) => s.setCalExport)
  const hours = useStore((s) => s.plannerHours) ?? DEFAULT_PLANNER_HOURS
  const setHours = useStore((s) => s.setPlannerHours)
  const hourLabel = (h: number) => (h === 0 || h === 24 ? 'midnight' : h === 12 ? 'noon' : format(new Date(2000, 0, 1, h), 'h a'))
  return (
    <>
      <Group title="Planner day" hint="The hours the planner shows. Anything scheduled earlier or later still appears: the day stretches to fit it.">
        <div className="row wrap">
          <label className="stack-label">
            From
            <select value={hours.start} onChange={(e) => setHours({ start: Number(e.target.value), end: Math.max(hours.end, Number(e.target.value) + 1) })}>
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </select>
          </label>
          <label className="stack-label">
            To
            <select value={hours.end} onChange={(e) => setHours({ start: Math.min(hours.start, Number(e.target.value) - 1), end: Number(e.target.value) })}>
              {Array.from({ length: 24 }, (_, i) => i + 1).map((h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </Group>
      <Group title="Default reminders" hint="Used by events and tasks that don’t set their own; change any item’s reminders in its editor.">
        <ReminderPicker title="Events" value={notify.defaultEvent} onChange={(v) => setNotify({ defaultEvent: v ?? [] })} allDayTime={notify.allDayTime} />
        <ReminderPicker title="Tasks" value={notify.defaultTask} onChange={(v) => setNotify({ defaultTask: v ?? [] })} allDayTime={notify.allDayTime} />
        <label className="stack-label">
          Time for all-day events &amp; “any time” tasks
          <input type="time" value={notify.allDayTime} onChange={(e) => e.target.value && setNotify({ allDayTime: e.target.value })} />
        </label>
        <p className="muted small">Any-time tasks remind at this time on their day; all-day events remind at this time the day before.</p>
      </Group>
      <Group title="What goes on the calendar" hint="For each space with its calendar turned on (Spaces & sync).">
        <label className="stack-label">
          Show the next
          <select value={calExport.daysAhead} onChange={(e) => setCalExport({ daysAhead: Number(e.target.value) })}>
            {[14, 30, 60, 90, 180, 365].map((d) => (
              <option key={d} value={d}>
                {d} days
              </option>
            ))}
          </select>
        </label>
        <p className="muted small">Repeating events go on for their next 4 weeks, so a daily one is a few dozen entries, not hundreds.</p>
        <label className="check">
          <input type="checkbox" checked={calExport.includeTasks} onChange={(e) => setCalExport({ includeTasks: e.target.checked })} />
          Tasks with a day or time
        </label>
        <label className="check">
          <input type="checkbox" checked={calExport.occasions !== false} onChange={(e) => setCalExport({ occasions: e.target.checked })} />
          Birthdays &amp; important dates (reminder the day before)
        </label>
        <label className="check">
          <input type="checkbox" checked={notify.showDetails} onChange={(e) => setNotify({ showDetails: e.target.checked })} />
          Pinned notes &amp; upcoming birthdays in event details
        </label>
        <p className="muted small">
          Changes go both ways: move or rename an event in Google Calendar and it changes here. Put ✅ before a title to mark
          it happened, or ✕ to mark it cancelled.
        </p>
      </Group>
    </>
  )
}

function TypesCard() {
  const types = useStore((s) => s.types)
  const kinds = useStore((s) => s.eventKinds)
  return (
    <Group title="Types & event kinds" hint="Record types (people, projects…) with their fields, and event kinds (workouts, time together…) with theirs.">
      <div className="chips">
        {types.map((t) => (
          <span key={t.id} className="chip">
            <span>
              {t.icon} {t.plural}
            </span>
          </span>
        ))}
      </div>
      <div className="chips">
        {kinds.map((k) => (
          <span key={k.id} className="chip">
            <span>
              {k.icon} {k.name}
            </span>
          </span>
        ))}
      </div>
      <Link className="btn" to="/types">
        Edit types &amp; kinds
      </Link>
    </Group>
  )
}

function GoogleCard() {
  const gcal = useStore((s) => s.gcal)
  const setGcal = useStore((s) => s.setGcal)
  const clientId = useStore((s) => clientIdOf(s))
  const [draftId, setDraftId] = useState(gcal.clientId)
  return (
    <Group
      title={`OAuth client ID ${clientId ? '✓' : '(required)'}`}
      hint={
        <>
          Sync needs a free OAuth client ID from your own Google Cloud project, with the Google Calendar API and Google Drive API
          enabled. <a href={SETUP_GUIDE} target="_blank" rel="noreferrer">Setup guide</a>.
        </>
      }
    >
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
    </Group>
  )
}

function AboutCard() {
  return (
    <Group title="Casebook" hint="A day planner, goal tracker and personal CRM. Works offline; syncs through your own Google accounts.">
      <AppVersion />
      <ViewportDebugToggle />
      <a className="link-btn small" href="https://github.com/CanyonTurtle/abc2#readme" target="_blank" rel="noreferrer">
        How Casebook works (README)
      </a>
    </Group>
  )
}

/** Show what the browser reports about the screen and keyboard (applies after a reload). */
function ViewportDebugToggle() {
  const read = () => {
    try {
      return localStorage.getItem(DEBUG_KEY) === '1'
    } catch {
      return false
    }
  }
  const [on, setOn] = useState(read)
  return (
    <label className="check small">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => {
          try {
            if (e.target.checked) localStorage.setItem(DEBUG_KEY, '1')
            else localStorage.removeItem(DEBUG_KEY)
          } catch {
            /* storage unavailable */
          }
          setOn(e.target.checked)
          location.reload()
        }}
      />
      Show screen &amp; keyboard readout (troubleshooting)
    </label>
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
    <>
      <Group title="Import contacts" hint="Bring people in from a .vcf file (iPhone, iCloud, Google). Each import can be undone.">
        <button className="btn" onClick={() => setImporting(true)}>
          👥 Import contacts (.vcf)…
        </button>
        {imports.length > 0 && (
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
        )}
      </Group>
      <Group
        title="Backup"
        hint="Every device keeps a full copy, and records in a Google space are also in that account’s Drive. Records in “This device” are only here, so export a backup now and then."
      >
        <div className="row wrap">
          <button className="btn" onClick={download}>
            ⬇ Export backup
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()}>
            ⬆ Restore from backup…
          </button>
        </div>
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
                setMsg('Restored ✓')
              }
            } catch {
              setMsg('That file is not a Casebook backup.')
            }
            e.target.value = ''
          }}
        />
        {msg && <div className="small">{msg}</div>}
      </Group>
      <Group title="Demo data" hint="Example people, events, tasks and goals, kept on this device only.">
        <label className="check">
          <input
            type="checkbox"
            checked={demo}
            onChange={(e) => (e.target.checked || confirm('Remove all the demo records?')) && setDemo(e.target.checked)}
          />
          Show demo data
        </label>
      </Group>
      <Group title="Start fresh" hint="Erases every record on this device, and in your Google spaces once it syncs." danger>
        <button className="btn danger ghost" onClick={() => confirm('Erase ALL data? This cannot be undone.') && clearAll()}>
          Erase everything
        </button>
      </Group>
      {importing && <ImportContacts onClose={() => setImporting(false)} />}
    </>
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
