import { allOccurrences } from './repeat'
import { addDays, format, parseISO } from 'date-fns'
import { spaceOf, useStore } from '../store'
import type { CalEvent, Entity, Space } from '../types'
import { gapi, GoogleError } from './google'

/**
 * The Google → Casebook half of calendar sync.
 *
 * Every entry Casebook writes carries a snapshot of the editable parts it wrote (title, times,
 * location, reminders) in its private extended properties. Google keeps those untouched when
 * someone edits the entry in Google Calendar (or the iPhone Calendar app), so an entry whose
 * current values differ from its snapshot was changed outside Casebook, whichever device wrote it.
 * Only the parts that differ are applied, so moving an entry never rewrites its title.
 *
 * Conflicts: if the Casebook record changed after the Google edit, Casebook wins and rewrites the
 * entry; otherwise the Google edit wins.
 */

export interface GEvent {
  id: string
  status?: string
  summary?: string
  description?: string
  location?: string
  updated?: string
  recurrence?: string[]
  recurringEventId?: string
  start?: { date?: string; dateTime?: string }
  end?: { date?: string; dateTime?: string }
  reminders?: { useDefault?: boolean; overrides?: { method?: string; minutes: number }[] }
  extendedProperties?: { private?: Record<string, string> }
}

/** The editable parts of an entry, normalized so Google's formatting doesn't count as a change. */
export interface CalSnap {
  cbT: string
  cbW: string
  cbL: string
  cbR: string
}

export function snapOf(g: Pick<GEvent, 'summary' | 'start' | 'end' | 'location' | 'reminders'>): CalSnap {
  const w = g.start?.date
    ? `d:${g.start.date}:${g.end?.date ?? ''}`
    : `t:${Date.parse(g.start?.dateTime ?? '')}:${Date.parse(g.end?.dateTime ?? '')}`
  const r = g.reminders?.useDefault
    ? 'default'
    : (g.reminders?.overrides ?? [])
        .map((o) => o.minutes)
        .sort((a, b) => a - b)
        .join(',')
  return { cbT: (g.summary ?? '').slice(0, 900), cbW: w, cbL: (g.location ?? '').slice(0, 900), cbR: r }
}

export interface PullResult {
  /** records changed in Casebook because of edits in Google */
  applied: number
  /** entries whose Casebook version should be written again (Casebook won a conflict) */
  rewrite: string[]
  /** calendar uids Casebook no longer has an entry for (deleted in Google and applied here) */
  forget: string[]
}

const later = (a?: string, b?: string) => Date.parse(a ?? '') > Date.parse(b ?? '')
const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + (m || 0)
}
const TICKS = /^(☐|☑️?|✅|✔️?)\s*/u
/** what an event's title can start with: ✅ happened, ✕ / ❌ called off */
const MARKS = /^(✅|☑️|✔️?|✕|❌|✖️?)\s*/u

/** Strip what Casebook adds to a title: the task checkbox and the record's emoji. */
function cleanTitle(summary: string, pushed: string, recordTitle: string, isTask: boolean) {
  let t = summary.trim()
  let done: boolean | undefined
  let prefix = pushed
  if (isTask) {
    const m = t.match(TICKS)
    if (m) {
      done = m[1] !== '☐'
      t = t.slice(m[0].length)
    }
    prefix = prefix.replace(TICKS, '')
  } else {
    const m = t.match(MARKS)
    if (m) {
      done = !/[✕❌✖]/u.test(m[1])
      t = t.slice(m[0].length)
    }
    prefix = prefix.replace(MARKS, '')
  }
  // what Casebook put before the title, e.g. "🏀 " (derived from what it wrote last time)
  const icon = prefix.endsWith(recordTitle) ? prefix.slice(0, prefix.length - recordTitle.length) : ''
  if (icon.trim() && t.startsWith(icon)) t = t.slice(icon.length)
  else if (icon.trim() && t.startsWith(icon.trim())) t = t.slice(icon.trim().length)
  return { title: t.trim(), done }
}

/** Google's all-day end date is exclusive; Casebook keeps the last day at 23:59. */
function allDayRange(g: GEvent) {
  const start = parseISO(`${g.start!.date}T00:00`)
  const endEx = g.end?.date ? parseISO(`${g.end.date}T00:00`) : addDays(start, 1)
  const last = endEx > start ? addDays(endEx, -1) : start
  return { start, end: parseISO(`${format(last, 'yyyy-MM-dd')}T23:59`) }
}

function remindersFrom(g: GEvent, allDay: boolean, allDayTime: string): number[] | undefined {
  if (g.reminders?.useDefault) return undefined
  let mins = (g.reminders?.overrides ?? []).map((o) => o.minutes)
  // all-day reminders were written relative to the all-day time the day before
  if (allDay) mins = mins.map((m) => m - (1440 - minutesOf(allDayTime))).filter((m) => m >= 0)
  return [...new Set(mins)].sort((a, b) => a - b)
}

const sameList = (a?: number[], b?: number[]) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** Fetch what changed in the calendar since last time (all of it, the first time). */
async function listChanges(space: Space, calId: string): Promise<{ items: GEvent[]; token?: string }> {
  const email = space.email!
  const base = `/calendars/${encodeURIComponent(calId)}/events`
  const saved = space.calPull?.cal === calId ? space.calPull.token : undefined
  for (const token of saved ? [saved, undefined] : [undefined]) {
    const items: GEvent[] = []
    let page: string | undefined
    try {
      do {
        const q = new URLSearchParams({ showDeleted: 'true', maxResults: '250' })
        if (token) q.set('syncToken', token)
        if (page) q.set('pageToken', page)
        const r = await gapi<{ items?: GEvent[]; nextPageToken?: string; nextSyncToken?: string }>(email, `${base}?${q}`)
        items.push(...(r.items ?? []))
        page = r.nextPageToken
        if (!page) return { items, token: r.nextSyncToken }
      } while (page)
    } catch (e) {
      // 410: the saved position expired; start over with a full listing
      if (token && e instanceof GoogleError && e.status === 410) continue
      throw e
    }
  }
  return { items: [] }
}

/**
 * Apply edits made in Google Calendar to this space's records. Runs before Casebook writes its own
 * changes, so the write that follows carries both.
 */
export async function pullCalendar(spaceId: string, calId: string): Promise<PullResult> {
  const result: PullResult = { applied: 0, rewrite: [], forget: [] }
  const space = useStore.getState().spaces.find((x) => x.id === spaceId)!
  const { items, token } = await listChanges(space, calId)
  const base = `/calendars/${encodeURIComponent(calId)}/events`

  for (const g of items) {
    if (g.recurrence?.length || g.recurringEventId) continue // repeating events stay Google-only
    const uid = g.extendedProperties?.private?.casebook
    if (!uid) {
      if (g.status !== 'cancelled') await importEntry(spaceId, g, base, space.email!)
      continue
    }
    const r = applyEntry(spaceId, uid, g)
    if (r === 'applied') result.applied++
    else if (r === 'rewrite') result.rewrite.push(uid)
    else if (r === 'forget') {
      result.applied++
      result.forget.push(uid)
    }
  }
  if (token) useStore.getState().patchSpace(spaceId, { calPull: { cal: calId, token } })
  return result
}

/**
 * An event created directly in the Casebook calendar becomes a Casebook event. Its ID comes from
 * Google's, so two devices importing it at once make the same record. The original is then removed;
 * the next write puts Casebook's own version (with links back to the app) in its place.
 */
async function importEntry(spaceId: string, g: GEvent, base: string, email: string) {
  const s = useStore.getState()
  const id = 'g' + g.id
  const known = s.events.some((e) => e.id === id) || !!s.deleted[`events:${id}`]
  if (!known && (g.start?.date || g.start?.dateTime)) {
    const allDay = !!g.start.date
    const range = allDay ? allDayRange(g) : { start: new Date(g.start.dateTime!), end: new Date(g.end?.dateTime ?? g.start.dateTime!) }
    s.upsertEvent({
      id,
      title: (g.summary ?? '').trim() || 'Untitled event',
      start: range.start.toISOString(),
      end: (range.end > range.start ? range.end : new Date(range.start.getTime() + 30 * 60000)).toISOString(),
      allDay,
      location: g.location ?? '',
      description: g.description ?? '',
      entityIds: [],
      reminders: remindersFrom(g, allDay, s.notify.allDayTime),
      space: spaceId,
    })
  }
  try {
    await gapi(email, `${base}/${encodeURIComponent(g.id)}`, { method: 'DELETE' })
  } catch (e) {
    if (!(e instanceof GoogleError) || (e.status !== 404 && e.status !== 410)) throw e
  }
}

type Outcome = 'none' | 'applied' | 'rewrite' | 'forget'

function applyEntry(spaceId: string, uid: string, g: GEvent): Outcome {
  const s = useStore.getState()
  const [kind, rest] = uid.split(/-(.+)/)
  const id = (rest ?? '').replace(/@casebook$/, '')
  const ev = kind === 'event' ? allOccurrences(s.events).find((e) => e.id === id) : undefined
  const task = kind === 'task' ? s.entities.find((e) => e.id === id && e.typeId === 'task') : undefined
  const rec = ev ?? task
  // deleted, or moved to another space: Casebook already handles those entries itself
  if (!rec || spaceOf(rec) !== spaceId) return 'none'
  if (task && !task.fields.start && !task.fields.due) return 'none'

  if (g.status === 'cancelled') {
    if (later(rec.updatedAt, g.updated)) return 'rewrite' // changed here since: put it back
    if (ev) s.deleteEvent(ev.id)
    // a task deleted from the calendar is only taken off the schedule, so nothing about it is lost
    else s.updateEntity(task!.id, { fields: { ...task!.fields, start: null, duration: null, due: null } })
    return 'forget'
  }

  const p = g.extendedProperties?.private ?? {}
  if (!('cbW' in p)) return 'none' // written before two-way sync: no snapshot to compare with yet
  const now = snapOf(g)
  const changed = (k: keyof CalSnap) => now[k] !== (p[k] ?? '')
  if (!changed('cbT') && !changed('cbW') && !changed('cbL') && !changed('cbR')) return 'none'
  if (later(rec.updatedAt, g.updated)) return 'rewrite'

  const adt = s.notify.allDayTime
  if (ev) {
    const next: CalEvent = { ...ev }
    if (changed('cbT') && p.cbT.length < 900) {
      const c = cleanTitle(g.summary ?? '', p.cbT, ev.title, false)
      next.title = c.title || ev.title
      // a ✅ or ✕ added or removed in Google records the outcome
      const before = p.cbT.match(MARKS)?.[1]
      const nowMark = g.summary?.trim().match(MARKS)?.[1]
      if (before !== nowMark) {
        if (c.done === true) next.outcome = 'happened'
        else if (c.done === false) next.outcome = ev.outcome === 'missed' ? 'missed' : 'cancelled'
        else next.outcome = undefined
        if (next.outcome !== 'cancelled') next.outcomeBy = undefined
      }
    }
    if (changed('cbW') && (g.start?.date || g.start?.dateTime)) {
      next.allDay = !!g.start.date
      const range = next.allDay ? allDayRange(g) : { start: new Date(g.start.dateTime!), end: new Date(g.end?.dateTime ?? g.start.dateTime!) }
      next.start = range.start.toISOString()
      next.end = (range.end > range.start ? range.end : new Date(range.start.getTime() + 30 * 60000)).toISOString()
    }
    if (changed('cbL') && p.cbL.length < 900) next.location = g.location ?? ''
    if (changed('cbR')) {
      const rem = remindersFrom(g, !!next.allDay, adt)
      if (!sameList(rem, ev.reminders)) next.reminders = rem
    }
    if (JSON.stringify(next) === JSON.stringify(ev)) return 'none'
    s.upsertEvent(next)
    return 'applied'
  }

  const t = task as Entity
  const patch: Partial<Entity> = {}
  const fields = { ...t.fields }
  if (changed('cbT') && p.cbT.length < 900) {
    const { title, done } = cleanTitle(g.summary ?? '', p.cbT, t.title, true)
    if (title && title !== t.title) patch.title = title
    const wasDone = TICKS.exec(p.cbT)?.[1] !== '☐'
    if (done !== undefined && done !== wasDone && done !== !!t.fields.done) {
      fields.done = done
      fields.completedAt = done ? new Date().toISOString() : null
    }
  }
  if (changed('cbW') && (g.start?.date || g.start?.dateTime)) {
    if (g.start.date) {
      // made all-day in Google: an "any time" task on that day
      Object.assign(fields, { start: null, duration: null, due: g.start.date })
    } else {
      const start = new Date(g.start.dateTime!)
      const end = new Date(g.end?.dateTime ?? g.start.dateTime!)
      const dur = Math.max(5, Math.round((end.getTime() - start.getTime()) / 60000))
      const anyTimeSlot = !t.fields.start && format(start, 'HH:mm') === adt && dur === 15
      if (anyTimeSlot) fields.due = format(start, 'yyyy-MM-dd') // still "any time", on another day
      else Object.assign(fields, { start: start.toISOString(), duration: dur, due: format(start, 'yyyy-MM-dd') })
    }
  }
  if (changed('cbR') && !t.fields.done) {
    const rem = remindersFrom(g, false, adt)
    if (!sameList(rem, t.reminders)) patch.reminders = rem
  }
  if (JSON.stringify(fields) !== JSON.stringify(t.fields)) patch.fields = fields
  if (!Object.keys(patch).length) return 'none'
  s.updateEntity(t.id, patch)
  return 'applied'
}
