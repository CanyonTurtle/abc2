import { allOccurrences } from './repeat'
import { addDays, format, startOfDay } from 'date-fns'
import { create } from 'zustand'
import { COLORS } from './palette'
import { isApplyingRemote, spaceOf, uid, useStore, type Data } from '../store'
import type { Space } from '../types'
import { exportItems, stillExists, type ExportItem } from './calendarSync'
import { pullCalendar, snapOf } from './calendarPull'
import { noteRemote, syncFinished } from './debrief'
import { readSpaceFile, syncSpaceData } from './driveSync'
import { canRenew, currentToken, gapi, GoogleError, onTokenChange, renewToken, signIn, signInWithRedirect, signOut } from './google'

/* ---------- status (runtime only) ---------- */

export type SpaceSyncState = 'idle' | 'syncing' | 'needs-auth' | 'error' | 'offline'
export interface SpaceStatus {
  state: SpaceSyncState
  /** local changes not yet in Google (records + calendar entries) */
  pending: number
  message?: string
}
export const useSyncStatus = create<{ spaces: Record<string, SpaceStatus> }>(() => ({ spaces: {} }))
const setSpaceStatus = (id: string, p: Partial<SpaceStatus>) =>
  useSyncStatus.setState((s) => ({ spaces: { ...s.spaces, [id]: { ...(s.spaces[id] ?? { state: 'idle', pending: 0 }), ...p } } }))

const dropStatus = (id: string) =>
  useSyncStatus.setState((s) => {
    const spaces = { ...s.spaces }
    delete spaces[id]
    return { spaces }
  })

export const googleSpaces = (s: Pick<Data, 'spaces'>) => s.spaces.filter((x) => x.kind === 'google' && x.email)

/** Summary for the sync button: the space that most needs attention. */
export function overallStatus(spaces: Space[], status: Record<string, SpaceStatus>) {
  const g = spaces.filter((x) => x.kind === 'google')
  const order: SpaceSyncState[] = ['needs-auth', 'error', 'syncing', 'offline', 'idle']
  let worst: { space: Space; st: SpaceStatus } | null = null
  let pending = 0
  for (const sp of g) {
    const st = status[sp.id] ?? { state: 'idle', pending: 0 }
    pending += st.pending
    if (!worst || order.indexOf(st.state) < order.indexOf(worst.st.state)) worst = { space: sp, st }
  }
  return { worst, pending, any: g.length > 0 }
}

export const clientIdOf = (s: Data) => s.gcal.clientId.trim() || (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || ''

/* ---------- calendar mapping ---------- */

/** Google event IDs must use base32hex characters (0-9, a-v); hex of the UID is stable and valid. */
export const googleEventId = (uid: string) =>
  'cb' +
  Array.from(new TextEncoder().encode(uid.replace(/@casebook$/, '')))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')

// Google Calendar's 11 event colors (colorId → hex)
const GOOGLE_COLORS: [string, string][] = [
  ['1', '#7986cb'], ['2', '#33b679'], ['3', '#8e24aa'], ['4', '#e67c73'], ['5', '#f6bf26'], ['6', '#f4511e'],
  ['7', '#039be5'], ['8', '#616161'], ['9', '#3f51b5'], ['10', '#0b8043'], ['11', '#d50000'],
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
    // Google's end date is exclusive: the day after the last day (unless already given as a midnight)
    const endEx = e.end > e.start && format(e.end, 'HH:mm') === '00:00' ? e.end : addDays(startOfDay(e.end), 1)
    start = { date: day(e.start) }
    end = { date: day(endEx) }
  } else {
    start = { dateTime: e.start.toISOString(), timeZone: tz() }
    end = { dateTime: e.end.toISOString(), timeZone: tz() }
  }
  const overrides = e.alarms
    .map((a) => Math.round(a.at ? (e.start.getTime() - a.at.getTime()) / 60000 : (a.minutesBefore ?? 0)))
    .filter((m) => m >= 0 && m <= 40320)
  const body = {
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
    extendedProperties: { private: { casebook: i.uid } as Record<string, string> },
  }
  // what we wrote, so edits made in Google can be told apart (see calendarPull)
  Object.assign(body.extendedProperties.private, snapOf(body))
  return body
}

/** Bump to rewrite every entry once (e.g. when the written format changes). */
const PUSH_V = 'v2:'

/** Calendar entries a space needs to add/update/remove. */
export function calendarPlan(s: Data, space: Space, now = new Date()) {
  const items = exportItems(s, now, space.id)
  const synced = space.calSynced ?? {}
  const upserts = items.filter((i) => synced[i.uid]?.h !== PUSH_V + i.hash)
  const current = new Set(items.map((i) => i.uid))
  // gone, or moved to another space; items that merely scrolled into the past stay
  const deletes = Object.keys(synced).filter((u) => !current.has(u) && (!stillExists(s, u) || !inSpace(s, u, space.id)))
  return { items, upserts, deletes }
}

function inSpace(s: Data, calUid: string, spaceId: string) {
  const [kind, rest] = calUid.split(/-(.+)/)
  const id = rest.replace(/@casebook$/, '')
  const r =
    kind === 'event'
      ? allOccurrences(s.events).find((e) => e.id === id)
      : kind === 'routine'
        ? s.routines.find((x) => x.id === id.split('~')[0])
        : kind === 'occasion'
          ? s.entities.find((e) => e.id === id.split('~')[0])
          : s.entities.find((e) => e.id === id)
  return !!r && spaceOf(r) === spaceId
}

/** Rough count of local changes this space hasn't pushed yet. */
function pendingFor(s: Data, space: Space): number {
  let n = 0
  if (space.drive) {
    const since = space.lastDataSync ?? ''
    for (const col of ['entities', 'events', 'notes', 'links', 'goalLogs'] as const)
      for (const r of s[col] as { space?: string; updatedAt?: string }[]) if (spaceOf(r) === space.id && (r.updatedAt ?? '') > since) n++
    for (const t of Object.values(s.deleted)) if (t.space === space.id && t.at > since) n++
  }
  if (space.calendar) {
    const { upserts, deletes } = calendarPlan(s, space)
    n += upserts.length + deletes.length
  }
  return n
}

/* ---------- calendar per space ---------- */

const verifiedCal = new Set<string>()
const CAL_DESCRIPTION =
  'Events and tasks from Casebook. Edits here (times, titles, reminders, deleting) sync back to Casebook; new events added here become Casebook events.'

/** Make sure the space has a calendar; `created` = we just made one (record it in Drive right away). */
async function ensureCalendar(space: Space): Promise<{ id: string; created: boolean }> {
  const email = space.email!
  if (space.calendarId && verifiedCal.has(space.calendarId)) return { id: space.calendarId, created: false }
  if (space.calendarId) {
    try {
      const cal = await gapi<{ description?: string }>(email, `/calendars/${encodeURIComponent(space.calendarId)}`)
      if (cal.description?.includes('overwritten'))
        await gapi(email, `/calendars/${encodeURIComponent(space.calendarId)}`, { method: 'PATCH', body: JSON.stringify({ description: CAL_DESCRIPTION }) })
      verifiedCal.add(space.calendarId)
      return { id: space.calendarId, created: false }
    } catch (e) {
      if (!(e instanceof GoogleError) || (e.status !== 404 && e.status !== 410)) throw e
    }
  }
  const cal = await gapi<{ id: string }>(email, '/calendars', {
    method: 'POST',
    body: JSON.stringify({
      summary: space.shared ? `Casebook · ${space.name}` : 'Casebook',
      description: CAL_DESCRIPTION,
      timeZone: tz(),
    }),
  })
  useStore.getState().patchSpace(space.id, { calendarId: cal.id, calSynced: {} })
  verifiedCal.add(cal.id)
  return { id: cal.id, created: true }
}

async function syncCalendar(spaceId: string) {
  const s0 = useStore.getState()
  const space0 = s0.spaces.find((x) => x.id === spaceId)!
  const { id: calId } = await ensureCalendar(space0)
  // Google → Casebook first, so the write below carries both sides' changes
  const beforePull = useStore.getState()
  const pulled = await pullCalendar(spaceId, calId)
  // edits made in Google Calendar are news like any other device's (not on a calendar's first sync)
  if (space0.lastCalSync) noteRemote(beforePull, useStore.getState(), `${space0.icon} ${space0.name}`)
  if (pulled.rewrite.length || pulled.forget.length)
    useStore.getState().patchSpace(spaceId, (sp) => {
      const m = { ...(sp.calSynced ?? {}) }
      for (const u of pulled.rewrite) if (m[u]) m[u] = { ...m[u], h: '' }
      for (const u of pulled.forget) delete m[u]
      return { calSynced: m }
    })
  const space = useStore.getState().spaces.find((x) => x.id === spaceId)!
  const email = space.email!
  const before = space.calSynced ?? {}
  const { upserts, deletes } = calendarPlan(useStore.getState(), space)
  const base = `/calendars/${encodeURIComponent(calId)}/events`
  const mark = (fn: (m: Record<string, { h: string; start: string; title: string }>) => void) =>
    useStore.getState().patchSpace(spaceId, (sp) => {
      const m = { ...(sp.calSynced ?? {}) }
      fn(m)
      return { calSynced: m }
    })
  const jobs: (() => Promise<void>)[] = [
    ...upserts.map((i) => async () => {
      const body = toGoogleEvent(i)
      const insert = () => gapi(email, base, { method: 'POST', body: JSON.stringify(body) })
      const update = () => gapi(email, `${base}/${body.id}`, { method: 'PUT', body: JSON.stringify(body) })
      const known = !!before[i.uid]
      try {
        await (known ? update() : insert())
      } catch (e) {
        if (!(e instanceof GoogleError)) throw e
        if (known && e.status === 404) await insert()
        else if (!known && e.status === 409) await update()
        else throw e
      }
      mark((m) => (m[i.uid] = { h: PUSH_V + i.hash, start: i.start.toISOString(), title: i.label }))
    }),
    ...deletes.map((u) => async () => {
      try {
        await gapi(email, `${base}/${googleEventId(u)}`, { method: 'DELETE' })
      } catch (e) {
        if (!(e instanceof GoogleError) || (e.status !== 404 && e.status !== 410)) throw e
      }
      mark((m) => delete m[u])
    }),
  ]
  // Google limits how fast one account may write: pace the writes (a new series or an edit to one
  // can mean dozens), retry the ones it refuses, and if it keeps refusing, leave the rest for later
  // (everything written so far is already marked as synced)
  const queue = [...jobs]
  let slowDown: SlowDown | null = null
  await Promise.all(
    Array.from({ length: Math.min(2, queue.length) }, async () => {
      for (let job = queue.shift(); job && !slowDown; job = queue.shift()) {
        await pace()
        try {
          await withBackoff(job)
        } catch (e) {
          if (!(e instanceof SlowDown)) throw e
          slowDown = e
        }
      }
    }),
  )
  const cutoff = addDays(startOfDay(new Date()), -2).toISOString()
  useStore.getState().patchSpace(spaceId, (sp) => ({
    lastCalSync: new Date().toISOString(),
    calSynced: Object.fromEntries(Object.entries(sp.calSynced ?? {}).filter(([, v]) => v.start >= cutoff)),
  }))
  if (slowDown) throw slowDown
}

/* ---------- Google's rate limits ---------- */

/** Google refused writes for a while: the rest wait for the next sync. */
class SlowDown extends Error {}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const isRateLimit = (e: unknown) =>
  e instanceof GoogleError && (e.status === 429 || (e.status === 403 && /rate ?limit|usage limit|quota/i.test(e.message)))

/** Writes start at most every 200 ms (about 5 a second, under Google's per-user limit). */
const WRITE_GAP_MS = 200
let nextWrite = 0
async function pace() {
  const now = Date.now()
  const at = Math.max(now, nextWrite)
  nextWrite = at + WRITE_GAP_MS
  if (at > now) await wait(at - now)
}

/** Retry a write Google rate-limited: back off about 1, 2, 4 and 8 seconds, then give up for this sync. */
async function withBackoff(job: () => Promise<void>) {
  for (let i = 0; ; i++) {
    try {
      return await job()
    } catch (e) {
      if (!isRateLimit(e)) throw e
      if (i >= 4) throw new SlowDown('Google asked Casebook to slow down; the rest syncs in a minute.')
      await wait(1000 * 2 ** i + Math.random() * 500)
    }
  }
}
let retryTimer = 0

/* ---------- sync all spaces ---------- */

let running: Promise<void> | null = null
let again = false

/**
 * Sync every Google space: records via Drive first (so the calendar reflects other devices' edits),
 * then its calendar. `interactive` = called from a tap: it may renew one expired Google sign-in.
 */
export function syncAll(interactive = false): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = doSyncAll(interactive).finally(() => {
    running = null
    if (again) {
      again = false
      void syncAll(false)
    }
  })
  return running
}

function explain(e: unknown): string {
  const m = (e as Error).message ?? String(e)
  if (/Drive API has not been used|drive.googleapis.com/i.test(m)) return 'Enable the Google Drive API in your Google Cloud project (see Settings → setup guide).'
  if (/insufficient.*scope/i.test(m)) return 'Casebook needs one more permission: tap “Sign in & sync” to grant Drive access.'
  return m
}

async function doSyncAll(interactive: boolean) {
  try {
    await syncEachSpace(interactive)
  } finally {
    // say what other devices and people changed (a popup when you've just come back, else a toast)
    syncFinished()
  }
}

async function syncEachSpace(interactive: boolean) {
  let renewed = false
  for (const space of googleSpaces(useStore.getState())) {
    const id = space.id
    if (!navigator.onLine) {
      setSpaceStatus(id, { state: 'offline', pending: pendingFor(useStore.getState(), space) })
      continue
    }
    // the last attempt said this sign-in lacks a permission (e.g. Drive): ask Google for consent again
    const needConsent = !!useSyncStatus.getState().spaces[id]?.message?.includes('permission')
    // the sign-in helper renews an expired sign-in without asking
    if (!currentToken(space.email) && !needConsent && canRenew(space.email)) await renewToken(space.email!).catch(() => false)
    if (!currentToken(space.email) || needConsent) {
      // a tap can open one Google sign-in (browsers allow one pop-up per tap)
      if (!interactive || renewed) {
        setSpaceStatus(id, { state: 'needs-auth', pending: pendingFor(useStore.getState(), space) })
        continue
      }
      renewed = true
      await signIn(clientIdOf(useStore.getState()), { hint: space.email, prompt: needConsent ? 'consent' : '' })
    }
    setSpaceStatus(id, { state: 'syncing', message: undefined })
    let sid = id
    try {
      if (space.drive) {
        sid = (await syncSpaceData(id)).spaceId // the file may give this space another device's identity
        if (sid !== id) dropStatus(id)
      }
      const sp = useStore.getState().spaces.find((x) => x.id === sid)!
      if (sp.calendar) {
        // pull first (above), so a calendar another device already made is adopted, not duplicated;
        // a newly made calendar is written to Drive straight away so other devices find it
        const { created } = await ensureCalendar(sp)
        if (created && sp.drive) await syncSpaceData(sid)
        await syncCalendar(sid)
      }
      const fresh = useStore.getState().spaces.find((x) => x.id === sid)
      if (fresh) setSpaceStatus(sid, { state: 'idle', pending: pendingFor(useStore.getState(), fresh) })
    } catch (e) {
      if (e instanceof SlowDown) {
        // not an error you need to act on: try again shortly
        setSpaceStatus(sid, { state: 'idle', message: e.message, pending: pendingFor(useStore.getState(), space) })
        clearTimeout(retryTimer)
        retryTimer = window.setTimeout(() => void syncAll(), 60000)
        continue
      }
      if (e instanceof GoogleError && e.status === 401) {
        setSpaceStatus(sid, { state: 'needs-auth', pending: pendingFor(useStore.getState(), space) })
        continue
      }
      if (e instanceof GoogleError && e.status === 404) verifiedCal.clear()
      const msg = explain(e)
      setSpaceStatus(sid, { state: msg.includes('permission') ? 'needs-auth' : 'error', message: msg, pending: pendingFor(useStore.getState(), space) })
    }
  }
}

/** Recompute pending counts without talking to Google. */
export function refreshPending() {
  const s = useStore.getState()
  for (const sp of googleSpaces(s)) {
    const st = useSyncStatus.getState().spaces[sp.id]
    const state = !currentToken(sp.email) && !canRenew(sp.email) ? 'needs-auth' : !navigator.onLine ? 'offline' : st?.state === 'syncing' ? 'syncing' : (st?.state ?? 'idle')
    setSpaceStatus(sp.id, { state: state === 'needs-auth' || state === 'offline' ? state : (st?.state ?? 'idle'), pending: pendingFor(s, sp) })
  }
}

/* ---------- accounts ---------- */

export interface AddedSpace {
  space: Space
  /** the account already had a Casebook space (e.g. the shared account, set up on another phone) */
  existing: boolean
  /** records only on this device that could be moved into it */
  localCount: number
}

/** Add a Google account as a space (popup). Must be called from a tap. */
export async function addGoogleAccount(opts: { redirect?: boolean } = {}): Promise<AddedSpace | null> {
  const s = useStore.getState()
  const clientId = clientIdOf(s)
  if (!clientId) throw new Error('Add your Google OAuth client ID first.')
  if (opts.redirect) {
    signInWithRedirect(clientId, { adding: true })
    return null // the page navigates away; finishAddingAccount runs on return
  }
  const { email } = await signIn(clientId, { prompt: 'select_account consent' })
  return finishAddingAccount(email)
}

/** After sign-in: recognise an existing Casebook space in that account, or start a new one. */
export async function finishAddingAccount(email: string): Promise<AddedSpace> {
  const s = useStore.getState()
  const known = s.spaces.find((x) => x.email === email)
  if (known) {
    void syncAll(false)
    return { space: known, existing: true, localCount: 0 }
  }
  let found: Awaited<ReturnType<typeof readSpaceFile>> = null
  let driveOk = true
  try {
    found = await readSpaceFile(email)
  } catch {
    driveOk = false // Drive not enabled yet: start with calendar only; the user can turn data sync on later
  }
  const g = googleSpaces(s).length
  const space: Space = {
    id: found?.file.space.id ?? uid(),
    name: found?.file.space.name ?? email.split('@')[0],
    icon: found?.file.space.icon ?? (g === 0 ? '🙋' : '👫'),
    color: found?.file.space.color ?? COLORS[(g * 3) % COLORS.length],
    shared: found?.file.space.shared ?? false,
    metaUpdatedAt: found?.file.space.metaUpdatedAt,
    kind: 'google',
    email,
    drive: driveOk,
    calendar: true,
    calendarId: found?.file.space.calendarId ?? null,
    driveFileId: found?.meta.id ?? null,
  }
  s.upsertSpace(space)
  const localCount = ['entities', 'events', 'notes', 'links', 'goalLogs'].reduce(
    (n, col) => n + (s[col as 'entities'] as { space?: string; batch?: string }[]).filter((r) => spaceOf(r) === 'local' && r.batch !== 'demo').length,
    0,
  )
  if (g === 0 && !found) s.setDefaultSpace(space.id)
  return { space, existing: !!found, localCount }
}

export function removeGoogleSpace(id: string, keepRecords: boolean) {
  const sp = useStore.getState().spaces.find((x) => x.id === id)
  if (sp?.email && !useStore.getState().spaces.some((x) => x.id !== id && x.email === sp.email)) signOut(sp.email)
  useStore.getState().removeSpace(id, keepRecords)
  useSyncStatus.setState((st) => {
    const spaces = { ...st.spaces }
    delete spaces[id]
    return { spaces }
  })
}

/** Delete a space's Casebook calendar in Google (needs a current sign-in). */
export async function deleteSpaceCalendar(id: string) {
  const sp = useStore.getState().spaces.find((x) => x.id === id)
  if (!sp?.email || !sp.calendarId) return
  try {
    await gapi(sp.email, `/calendars/${encodeURIComponent(sp.calendarId)}`, { method: 'DELETE' })
  } catch {
    /* already gone */
  }
  useStore.getState().patchSpace(id, { calendarId: null, calSynced: {}, calendar: false })
}

/* ---------- automatic sync ---------- */

let started = false
/** Sync a few seconds after each change, every few minutes (to pick up other devices), on reconnect and on reopen. */
export function startAutoSync() {
  if (started) return
  started = true
  let timer = 0
  const schedule = (delay = 2500) => {
    clearTimeout(timer)
    timer = window.setTimeout(() => {
      if (googleSpaces(useStore.getState()).length) syncAll(false).catch(() => {})
    }, delay)
  }
  let prev = useStore.getState()
  useStore.subscribe((s) => {
    const dataChanged =
      s.events !== prev.events ||
      s.entities !== prev.entities ||
      s.links !== prev.links ||
      s.notes !== prev.notes ||
      s.goalLogs !== prev.goalLogs ||
      s.dayNotes !== prev.dayNotes ||
      s.types !== prev.types ||
      s.views !== prev.views ||
      s.deleted !== prev.deleted ||
      s.notify !== prev.notify ||
      s.calExport !== prev.calExport
    const spacesChanged = s.spaces.length !== prev.spaces.length || s.spaces.some((x, i) => x.drive !== prev.spaces[i]?.drive || x.calendar !== prev.spaces[i]?.calendar || x.shared !== prev.spaces[i]?.shared || x.metaUpdatedAt !== prev.spaces[i]?.metaUpdatedAt)
    prev = s
    if (isApplyingRemote()) return // came from another device; nothing to push
    if (dataChanged || spacesChanged) {
      refreshPending()
      schedule()
    }
  })
  window.addEventListener('online', () => schedule(500))
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && schedule(500))
  onTokenChange(() => schedule(300))
  setInterval(() => document.visibilityState === 'visible' && schedule(0), 5 * 60 * 1000)
  refreshPending()
  schedule(800)
}
