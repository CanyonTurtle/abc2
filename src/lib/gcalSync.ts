import { addDays, format, startOfDay } from 'date-fns'
import { create } from 'zustand'
import { useStore, type Data } from '../store'
import { exportItems, stillExists, type ExportItem } from './calendarSync'
import { currentToken, fetchEmail, gapi, GoogleError, onTokenChange, signIn, signInWithRedirect, signOut } from './google'

/** Runtime sync status (not persisted). */
export interface SyncStatus {
  state: 'off' | 'idle' | 'syncing' | 'needs-auth' | 'error' | 'offline'
  pending: number
  message?: string
  progress?: { done: number; total: number }
}
export const useSyncStatus = create<SyncStatus>(() => ({ state: 'off', pending: 0 }))
const setStatus = (p: Partial<SyncStatus>) => useSyncStatus.setState(p)

export const clientIdOf = (s: Data) => s.gcal.clientId.trim() || (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || ''

/* ---------- what needs doing ---------- */

export function syncPlan(s: Data, now = new Date()) {
  const items = exportItems(s, now)
  const synced = s.gcal.synced
  const upserts = items.filter((i) => synced[i.uid]?.h !== i.hash)
  const current = new Set(items.map((i) => i.uid))
  const deletes = Object.keys(synced).filter((uid) => !current.has(uid) && !stillExists(s, uid))
  return { items, upserts, deletes }
}

/* ---------- mapping to Google ---------- */

/** Google event IDs must use base32hex characters (0-9, a-v); hex of the UID is stable and valid. */
export const googleEventId = (uid: string) =>
  'cb' +
  Array.from(new TextEncoder().encode(uid.replace(/@casebook$/, '')))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')

// Google Calendar's 11 event colors (colorId → hex)
const GOOGLE_COLORS: [string, string][] = [
  ['1', '#7986cb'],
  ['2', '#33b679'],
  ['3', '#8e24aa'],
  ['4', '#e67c73'],
  ['5', '#f6bf26'],
  ['6', '#f4511e'],
  ['7', '#039be5'],
  ['8', '#616161'],
  ['9', '#3f51b5'],
  ['10', '#0b8043'],
  ['11', '#d50000'],
]
const rgb = (hex: string) => {
  const m = hex.replace('#', '').match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i)
  return m ? m.slice(1).map((x) => parseInt(x, 16)) : null
}
export function nearestGoogleColor(hex: string): string | undefined {
  const c = rgb(hex)
  if (!c) return undefined
  let best = GOOGLE_COLORS[0][0]
  let bestD = Infinity
  for (const [id, h] of GOOGLE_COLORS) {
    const g = rgb(h)!
    const d = (c[0] - g[0]) ** 2 * 0.3 + (c[1] - g[1]) ** 2 * 0.59 + (c[2] - g[2]) ** 2 * 0.11
    if (d < bestD) {
      bestD = d
      best = id
    }
  }
  return best
}

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone

export function toGoogleEvent(i: ExportItem) {
  const e = i.event
  const day = (d: Date) => format(d, 'yyyy-MM-dd')
  let start, end
  if (e.allDay) {
    const endDay = day(e.end) === day(e.start) ? addDays(startOfDay(e.start), 1) : e.end
    start = { date: day(e.start) }
    end = { date: day(endDay) }
  } else {
    start = { dateTime: e.start.toISOString(), timeZone: tz() }
    end = { dateTime: e.end.toISOString(), timeZone: tz() }
  }
  const overrides = e.alarms
    .map((a) => Math.round(a.at ? (e.start.getTime() - a.at.getTime()) / 60000 : (a.minutesBefore ?? 0)))
    .filter((m) => m >= 0 && m <= 40320)
  return {
    id: googleEventId(i.uid),
    status: 'confirmed',
    summary: e.title,
    location: e.location ?? '',
    description: e.description ?? '',
    start,
    end,
    transparency: e.transparent ? 'transparent' : 'opaque',
    colorId: nearestGoogleColor(i.color),
    reminders: { useDefault: false, overrides: [...new Set(overrides)].slice(0, 5).map((minutes) => ({ method: 'popup', minutes })) },
    source: e.url ? { title: 'Open in Casebook', url: e.url } : undefined,
    extendedProperties: { private: { casebook: i.uid } },
  }
}

/* ---------- calendar ---------- */

/** The calendar is checked once per session (and again if a write says it's gone). */
let verifiedCalId: string | null = null

async function ensureCalendar(): Promise<string> {
  const { gcal, setGcal } = useStore.getState()
  if (gcal.calendarId && gcal.calendarId === verifiedCalId) return gcal.calendarId
  if (gcal.calendarId) {
    try {
      await gapi(`/calendars/${encodeURIComponent(gcal.calendarId)}`)
      verifiedCalId = gcal.calendarId
      return gcal.calendarId
    } catch (e) {
      if (!(e instanceof GoogleError) || (e.status !== 404 && e.status !== 410)) throw e
      // the calendar was deleted in Google: make a new one and resend everything
    }
  }
  const cal = await gapi<{ id: string }>('/calendars', {
    method: 'POST',
    body: JSON.stringify({
      summary: 'Casebook',
      description: 'Events and tasks from Casebook. Managed by the app: changes made here are overwritten by the next sync.',
      timeZone: tz(),
    }),
  })
  setGcal({ calendarId: cal.id, synced: {} })
  verifiedCalId = cal.id
  return cal.id
}

/**
 * Never synced → insert (falling back to update if Google already has that id, e.g. after a reinstall).
 * Synced before → update (falling back to insert if it was removed in Google). An update also revives
 * an event someone deleted in Google, since Google keeps deleted events' ids.
 */
async function upsert(calId: string, i: ExportItem, known: boolean) {
  const body = toGoogleEvent(i)
  const base = `/calendars/${encodeURIComponent(calId)}/events`
  const insert = () => gapi(base, { method: 'POST', body: JSON.stringify(body) })
  const update = () => gapi(`${base}/${body.id}`, { method: 'PUT', body: JSON.stringify(body) })
  try {
    await (known ? update() : insert())
  } catch (e) {
    if (!(e instanceof GoogleError)) throw e
    if (known && e.status === 404) await insert()
    else if (!known && e.status === 409) await update()
    else throw e
  }
}

async function remove(calId: string, uid: string) {
  try {
    await gapi(`/calendars/${encodeURIComponent(calId)}/events/${googleEventId(uid)}`, { method: 'DELETE' })
  } catch (e) {
    if (!(e instanceof GoogleError) || (e.status !== 404 && e.status !== 410)) throw e
  }
}

/* ---------- sync ---------- */

let running: Promise<void> | null = null
let again = false

/**
 * Push pending changes. `interactive` = called from a tap, so it may open Google's sign-in
 * when the hour-long token has expired.
 */
export function syncNow(interactive = false): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = doSync(interactive).finally(() => {
    running = null
    if (again) {
      again = false
      void syncNow(false)
    }
  })
  return running
}

async function doSync(interactive: boolean) {
  const s = useStore.getState()
  if (!s.gcal.connected) return setStatus({ state: 'off', pending: 0 })
  if (!navigator.onLine) return refreshStatus('offline')
  if (!currentToken()) {
    if (!interactive) return refreshStatus('needs-auth')
    await signIn(clientIdOf(s), { hint: s.gcal.email ?? undefined })
  }
  setStatus({ state: 'syncing', message: undefined })
  if (interactive) verifiedCalId = null // a manual sync re-checks that the calendar still exists
  try {
    const calId = await ensureCalendar()
    const before = useStore.getState().gcal.synced
    const { upserts, deletes } = syncPlan(useStore.getState())
    const total = upserts.length + deletes.length
    let done = 0
    setStatus({ progress: { done, total } })
    const jobs: (() => Promise<void>)[] = [
      ...upserts.map((i) => async () => {
        await upsert(calId, i, !!before[i.uid])
        useStore.getState().setGcal((g) => ({
          synced: { ...g.synced, [i.uid]: { h: i.hash, start: i.start.toISOString(), title: i.label } },
        }))
      }),
      ...deletes.map((uid) => async () => {
        await remove(calId, uid)
        useStore.getState().setGcal((g) => {
          const synced = { ...g.synced }
          delete synced[uid]
          return { synced }
        })
      }),
    ]
    // a few requests at a time keeps well under Google's rate limits
    const queue = [...jobs]
    await Promise.all(
      Array.from({ length: Math.min(4, queue.length) }, async () => {
        for (let job = queue.shift(); job; job = queue.shift()) {
          await job()
          setStatus({ progress: { done: ++done, total } })
        }
      }),
    )
    // forget bookkeeping for items well in the past
    const cutoff = addDays(startOfDay(new Date()), -2).toISOString()
    useStore.getState().setGcal((g) => ({
      lastSync: new Date().toISOString(),
      synced: Object.fromEntries(Object.entries(g.synced).filter(([, v]) => v.start >= cutoff)),
    }))
    refreshStatus('idle')
  } catch (e) {
    const err = e as Error
    if (e instanceof GoogleError && e.status === 401) return refreshStatus('needs-auth')
    if (e instanceof GoogleError && e.status === 404) verifiedCalId = null // calendar may be gone: re-check next time
    refreshStatus('error', err.message)
    throw err
  } finally {
    setStatus({ progress: undefined })
  }
}

function refreshStatus(state: SyncStatus['state'], message?: string) {
  const s = useStore.getState()
  const { upserts, deletes } = syncPlan(s)
  setStatus({ state: s.gcal.connected ? state : 'off', pending: upserts.length + deletes.length, message })
}

/* ---------- connect / disconnect ---------- */

export async function connectGoogle(opts: { redirect?: boolean } = {}) {
  const s = useStore.getState()
  const clientId = clientIdOf(s)
  if (!clientId) throw new Error('Add your Google OAuth client ID first.')
  if (opts.redirect) {
    s.setGcal({ connected: true })
    return signInWithRedirect(clientId) // the page navigates away; finishConnect runs on return
  }
  await signIn(clientId, { prompt: 'consent' })
  await finishConnect()
}

/** After a token arrives (popup or redirect): remember the account and do the first sync. */
export async function finishConnect() {
  const { setGcal } = useStore.getState()
  setGcal({ connected: true })
  const email = await fetchEmail()
  if (email) setGcal({ email })
  await syncNow(false)
}

export async function disconnectGoogle(opts: { deleteCalendar?: boolean } = {}) {
  const { gcal, setGcal } = useStore.getState()
  if (opts.deleteCalendar && gcal.calendarId && currentToken()) {
    try {
      await gapi(`/calendars/${encodeURIComponent(gcal.calendarId)}`, { method: 'DELETE' })
    } catch {
      /* already gone */
    }
  }
  signOut()
  setGcal({ connected: false, calendarId: opts.deleteCalendar ? null : gcal.calendarId, synced: opts.deleteCalendar ? {} : gcal.synced, email: null })
  setStatus({ state: 'off', pending: 0, message: undefined })
}

/* ---------- automatic sync ---------- */

let started = false
/** Sync a few seconds after each change, when coming back online, and when the app is reopened. */
export function startAutoSync() {
  if (started) return
  started = true
  let timer = 0
  const schedule = (delay = 2500) => {
    clearTimeout(timer)
    timer = window.setTimeout(() => {
      if (useStore.getState().gcal.connected) syncNow(false).catch(() => {})
      else setStatus({ state: 'off', pending: 0 })
    }, delay)
  }
  let prev = useStore.getState()
  useStore.subscribe((s) => {
    // only data changes matter, not sync bookkeeping
    if (s.events === prev.events && s.entities === prev.entities && s.links === prev.links && s.notes === prev.notes && s.notify === prev.notify && s.calExport === prev.calExport && s.types === prev.types && s.gcal.connected === prev.gcal.connected) {
      prev = s
      return
    }
    prev = s
    schedule()
  })
  window.addEventListener('online', () => schedule(500))
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && schedule(500))
  onTokenChange(() => schedule(300))
  schedule(800)
}
