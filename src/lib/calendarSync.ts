import { allOccurrences } from './repeat'
import { addDays, format, parseISO, startOfDay } from 'date-fns'
import { linkedIds, lookOf, spaceOf, type Data } from '../store'
import type { CalEvent, Entity, EventKind, Tag } from '../types'
import { deepLink } from './deeplink'
import { fieldText } from './fields'
import { kindOf } from './outcomes'
import { isNote, notesOf } from './notes'
import { isCheckin } from './checkins'
import { occurrences } from './routines'
import { upcomingOccasions, yearsLabel } from './occasions'
import { buildCalendar, hash, veventLines, type IcsAlarm, type IcsEvent } from './ics'

/** One item as it would be written to the calendar, plus its fingerprint. */
export interface ExportItem {
  uid: string
  hash: string
  event: IcsEvent
  /** for the UI */
  label: string
  icon: string
  /** the record's color (from its own look or its first linked record) */
  color: string
  start: Date
  kind: 'event' | 'task'
}

export interface ExportDiff {
  all: ExportItem[]
  added: ExportItem[]
  changed: ExportItem[]
  /** previously exported, now deleted (or no longer scheduled): must be removed by hand */
  removed: { uid: string; title: string; start: string }[]
}


/**
 * `mode`: 'timed' (relative to start), 'anyTime' (task with no time: relative to the all-day time
 * that day) or 'allDay' (all-day event: relative to the all-day time the day before).
 */
export const reminderLabel = (m: number, mode: 'timed' | 'anyTime' | 'allDay' = 'timed', allDayTime = '09:00') => {
  if (mode === 'allDay') {
    const t = fmtTime(allDayTime)
    return m === 0 ? `Day before at ${t}` : `${shortOffset(m)} before ${t} the day before`
  }
  if (m === 0) return mode === 'anyTime' ? `At ${fmtTime(allDayTime)}` : 'At start'
  if (m % 1440 === 0) return `${m / 1440} day${m === 1440 ? '' : 's'} before`
  if (m % 60 === 0) return `${m / 60} hour${m === 60 ? '' : 's'} before`
  return `${m} min before`
}
const shortOffset = (m: number) => (m % 1440 === 0 ? `${m / 1440}d` : m % 60 === 0 ? `${m / 60}h` : `${m}m`)
const fmtTime = (hhmm: string) => format(parseISO(`2000-01-01T${hhmm}`), 'h:mm a')

/**
 * Build everything that should be in the calendar for the export window.
 * With `space`, only that space's events and tasks; if the space is shared, descriptions only use
 * records, notes and links from that same space, so nothing private leaks into a shared calendar.
 */
export function exportItems(s: Data, now = new Date(), space?: string): ExportItem[] {
  const from = startOfDay(now)
  const to = addDays(from, s.calExport.daysAhead)
  const byId = new Map(s.entities.map((e) => [e.id, e]))
  const out: ExportItem[] = []
  const shared = !!space && !!s.spaces.find((x) => x.id === space)?.shared
  const visible = (r: { space?: string }) => !shared || spaceOf(r) === space
  const links = shared ? s.links.filter(visible) : s.links
  // a record's pinned notes (in a shared calendar, only shared notes linked in the open)
  const pinnedOf = (id: string) => notesOf(s.entities, links, id).filter((n) => n.fields.pinned && visible(n))

  const people = (ids: string[]) => ids.map((id) => byId.get(id)).filter((e): e is Entity => !!e && e.typeId !== 'task' && !isNote(e) && visible(e))

  /** "With …", pinned notes, birthday nudges — the CRM context that makes a reminder useful. */
  const context = (linked: Entity[], at: Date): string[] => {
    const lines: string[] = []
    if (linked.length) lines.push('With ' + linked.map((e) => `${lookOf(s.types, e).icon} ${e.title}`).join(', '))
    if (!s.notify.showDetails) return lines
    for (const e of linked.slice(0, 3)) {
      for (const n of pinnedOf(e.id).slice(0, 2)) lines.push(`📌 ${e.title}: ${n.title}`)
      for (const o of upcomingOccasions([e], s.types, at, 14)) {
        const what = o.birthday ? `${e.title}'s birthday` : `${o.text} (${e.title})`
        lines.push(`${o.icon} ${what} ${o.days === 0 ? 'is today' : `in ${o.days} day${o.days === 1 ? '' : 's'}`}`)
      }
    }
    return lines
  }

  /**
   * All-day items have no time of day, and calendar reminders can only point *before* the start
   * (midnight), so an all-day reminder fires the day before at the "all-day time" (minus the offset).
   */
  const allDayAlarm = (day: Date, minutesBefore: number, text: string): IcsAlarm => {
    const at = parseISO(`${format(addDays(day, -1), 'yyyy-MM-dd')}T${s.notify.allDayTime}`)
    return { at: new Date(at.getTime() - minutesBefore * 60000), text }
  }

  const push = (kind: ExportItem['kind'], event: IcsEvent, icon: string, label: string, color: string) =>
    out.push({
      uid: event.uid,
      hash: hash(veventLines(event).join('\n') + color),
      event,
      label,
      icon,
      color,
      start: event.start,
      kind,
    })

  for (const ev of allOccurrences(s.events)) {
    if (space && spaceOf(ev) !== space) continue
    // check-ins never go to the calendar
    if (isCheckin(ev, s.eventKinds)) continue
    const start = new Date(ev.start)
    const end = new Date(ev.end)
    if (end < from || start > to) continue
    // each occurrence of a series is its own Google event: only the next few weeks of them, so a
    // daily series is a few dozen entries rather than one per day of the whole window
    if (ev.seriesId && start > seriesHorizon(now)) continue
    const linked = people(ev.entityIds)
    const kind = kindOf(s.eventKinds ?? [], ev.kind)
    const icon = kind?.icon || (linked[0] ? lookOf(s.types, linked[0]).icon : '🗓')
    const color = kind?.color || (linked[0] ? lookOf(s.types, linked[0]).color : '#1f6f5c')
    // ✅ happened, ✕ called off (no reminders); you can set these from Google too
    const off = ev.outcome === 'cancelled' || ev.outcome === 'missed'
    const mark = ev.outcome === 'happened' ? '✅ ' : off ? '✕ ' : ''
    const offsets = off ? [] : (ev.reminders ?? s.notify.defaultEvent)
    const title = `${mark}${icon} ${ev.title}`
    const kindLine = kind ? kindDetails(kind, ev, s.tags ?? []) : ''
    const outcomeLine = ev.outcome
      ? `${{ happened: 'Happened', cancelled: 'Cancelled', missed: 'Missed' }[ev.outcome]}${ev.outcomeBy ? ` by ${ev.outcomeBy}` : ''}${ev.outcomeNote ? `: ${ev.outcomeNote}` : ''}`
      : ''
    // opens the planner on that day with this event's editor open
    const link = deepLink(`/?d=${format(start, 'yyyy-MM-dd')}&event=${encodeURIComponent(ev.id)}`, title)
    const desc = [
      ...(outcomeLine ? [outcomeLine] : []),
      ...(kindLine ? [kindLine] : []),
      ...context(linked, start),
      ...(ev.description ? ['', ev.description] : []),
      '',
      `Open in Casebook: ${link}`,
    ]
    push(
      'event',
      {
        uid: `event-${ev.id}@casebook`,
        sequence: 0,
        title,
        start,
        end,
        allDay: ev.allDay,
        location: ev.location || undefined,
        description: desc.join('\n').trim(),
        url: link,
        transparent: off || undefined,
        alarms: offsets.map((m) => (ev.allDay ? allDayAlarm(start, m, title) : { minutesBefore: m, text: title })),
      },
      icon,
      ev.title,
      color,
    )
  }

  if (s.calExport.includeTasks)
    for (const t of s.entities) {
      if (t.typeId !== 'task' || (!t.fields.start && !t.fields.due)) continue
      if (space && spaceOf(t) !== space) continue
      // "any time" tasks become a short entry at the all-day time, so their reminder can fire that morning
      const timed = !!t.fields.start
      const start = timed
        ? new Date(String(t.fields.start))
        : parseISO(`${String(t.fields.due).slice(0, 10)}T${s.notify.allDayTime}`)
      const end = new Date(start.getTime() + (timed ? Number(t.fields.duration) || 30 : 15) * 60000)
      if (end < from || start > to) continue
      const linked = people(linkedIds(links, t.id))
      const done = !!t.fields.done
      const icon = t.icon || (linked[0] ? lookOf(s.types, linked[0]).icon : '')
      const color = t.color || (linked[0] ? lookOf(s.types, linked[0]).color : '#1f8a5c')
      const title = `${done ? '✅' : '☐'} ${icon ? icon + ' ' : ''}${t.title}`
      const offsets = done ? [] : (t.reminders ?? s.notify.defaultTask)
      const meta = [`Task${t.fields.priority === 'High' ? ' · High priority' : ''}${done ? ' · done' : ''}${timed ? '' : ' · any time today'}`]
      const link = deepLink(`/entities/${encodeURIComponent(t.id)}`, title)
      const desc = [...meta, ...context(linked, start), '', `Open in Casebook: ${link}`]
      push(
        'task',
        {
          uid: `task-${t.id}@casebook`,
          sequence: 0,
          title,
          start,
          end,
          description: desc.join('\n').trim(),
          url: link,
          transparent: true,
          alarms: offsets.map((m) => ({ minutesBefore: m, text: title })),
        },
        icon || '📋',
        t.title,
        color,
      )
    }

  // birthdays and important dates: an all-day entry each year, reminding the day before
  if (s.calExport.occasions !== false) {
    const subjects = s.entities.filter((e) => !space || spaceOf(e) === space)
    for (const o of upcomingOccasions(subjects, s.types, from, s.calExport.daysAhead)) {
      const e = o.entity
      const y = yearsLabel(o)
      const title = o.birthday ? `🎂 ${e.title}'s birthday${y ? ` (${y})` : ''}` : `${o.icon} ${o.text} · ${e.title}${y ? ` (${y})` : ''}`
      const link = deepLink(`/entities/${encodeURIComponent(e.id)}`, title)
      const pinned = s.notify.showDetails ? pinnedOf(e.id).slice(0, 3).map((n) => `📌 ${n.title}`) : []
      push(
        'event',
        {
          uid: `occasion-${o.key}~${format(o.next, 'yyyy')}@casebook`,
          sequence: 0,
          title,
          start: o.next,
          end: o.next,
          allDay: true,
          transparent: true,
          description: [...pinned, ...(pinned.length ? [''] : []), `Open in Casebook: ${link}`].join('\n'),
          url: link,
          alarms: [allDayAlarm(o.next, 0, title)],
        },
        o.icon,
        title,
        lookOf(s.types, e).color,
      )
    }
  }

  // planning routines: one entry per occurrence, opening the session
  for (const r of s.routines ?? []) {
    if (!r.calendar || (space && spaceOf(r) !== space)) continue
    for (const start of occurrences(r, from, to)) {
      const key = format(start, 'yyyy-MM-dd')
      const title = `${r.icon} ${r.name}`
      const link = deepLink(`/routines/${encodeURIComponent(r.id)}`, title)
      const steps = r.steps.map((st, i) => `${i + 1}. ${st.title}`)
      push(
        'event',
        {
          uid: `routine-${r.id}~${key}@casebook`,
          sequence: 0,
          title,
          start,
          end: new Date(start.getTime() + (r.minutes ?? 30) * 60000),
          description: [...steps, '', `Start in Casebook: ${link}`].join('\n'),
          url: link,
          alarms: s.notify.defaultEvent.map((m) => ({ minutesBefore: m, text: title })),
        },
        r.icon,
        r.name,
        r.color,
      )
    }
  }

  return out.sort((a, b) => a.start.getTime() - b.start.getTime())
}

/** Compare what we'd export now with what was last exported. */
export function diffExport(s: Data, now = new Date()): ExportDiff {
  const all = exportItems(s, now)
  const prev = s.calExport.items
  const added = all.filter((i) => !prev[i.uid])
  const changed = all.filter((i) => prev[i.uid] && prev[i.uid].h !== i.hash)
  const current = new Set(all.map((i) => i.uid))
  const today = startOfDay(now).toISOString()
  const removed = Object.entries(prev)
    .filter(([uid, p]) => !current.has(uid) && p.start >= today && !stillExists(s, uid))
    .map(([uid, p]) => ({ uid, title: p.title, start: p.start }))
  return { all, added, changed, removed }
}

/** How far ahead occurrences of repeating events go to Google Calendar. */
export const SERIES_DAYS_AHEAD = 28
const seriesHorizon = (now: Date) => addDays(startOfDay(now), SERIES_DAYS_AHEAD)

/** An item that merely scrolled out of the window (or out of "include tasks") isn't "removed". */
export function stillExists(s: Data, uid: string) {
  const [kind, rest] = uid.split(/-(.+)/)
  const id = rest.replace(/@casebook$/, '')
  if (kind === 'event') {
    const ev = allOccurrences(s.events).find((e) => e.id === id)
    // an occurrence beyond the series horizon isn't on the calendar any more
    return !!ev && !(ev.seriesId && new Date(ev.start) > seriesHorizon(new Date()))
  }
  if (kind === 'routine') return s.routines.some((r) => r.id === id.split('~')[0] && r.calendar)
  if (kind === 'occasion') {
    // entity~label~MM-DD~year: still there if that date is still on the record
    const [eid, label, md] = id.split('~')
    const e = s.entities.find((x) => x.id === eid)
    return s.calExport.occasions !== false && !!e && upcomingOccasions([e], s.types, new Date(), 366).some((o) => o.key === `${eid}~${label}~${md}`)
  }
  const t = s.entities.find((e) => e.id === id)
  return !!t && (!!t.fields.start || !!t.fields.due)
}

/** Build the .ics for the given items and the bookkeeping to store once it's been handed to the calendar. */
export function prepareExport(s: Data, items: ExportItem[], removedUids: string[], now = new Date()) {
  const prev = s.calExport.items
  const nextItems = { ...prev }
  const events = items.map((i) => {
    const p = prev[i.uid]
    const seq = p ? (p.h === i.hash ? p.seq : p.seq + 1) : 0
    nextItems[i.uid] = { h: i.hash, seq, start: i.start.toISOString(), title: i.label }
    return { ...i.event, sequence: seq }
  })
  for (const uid of removedUids) delete nextItems[uid]
  // forget items that are in the past
  const cutoff = addDays(startOfDay(now), -1).toISOString()
  for (const [uid, p] of Object.entries(nextItems)) if (p.start < cutoff) delete nextItems[uid]
  return { ics: buildCalendar(events, 'Casebook', now), items: nextItems }
}

export const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

/**
 * Hand the file to the system. On iPhone/iPad, opening a text/calendar file shows Calendar's
 * "Add All" sheet; elsewhere it downloads (double-click to import).
 */
export function deliverIcs(ics: string, filename: string) {
  const file = new File([ics], filename, { type: 'text/calendar' })
  const url = URL.createObjectURL(file)
  if (isIOS()) {
    const w = window.open(url, '_blank')
    if (!w) location.href = url
  } else {
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export async function shareIcs(ics: string, filename: string) {
  const file = new File([ics], filename, { type: 'text/calendar' })
  if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: 'Casebook schedule' })
  else deliverIcs(ics, filename)
}

/** "Workout · Run · Distance (mi): 3.1" */
function kindDetails(kind: EventKind, ev: CalEvent, tags: Tag[]): string {
  const parts = kind.fields.map((f) => {
    const t = fieldText(ev.fields?.[f.key], tags)
    return t ? (f.type === 'select' ? t : `${f.label}: ${t}`) : ''
  })
  return [`${kind.icon} ${kind.name}`, ...parts.filter(Boolean)].join(' · ')
}
