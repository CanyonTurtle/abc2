import { addDays, differenceInCalendarDays, format, parseISO, setYear, startOfDay } from 'date-fns'
import { linkedIds, lookOf, type Data } from '../store'
import type { CalEvent, Entity } from '../types'
import { buildCalendar, hash, veventLines, type IcsAlarm, type IcsEvent } from './ics'

/** One item as it would be written to the calendar, plus its fingerprint. */
export interface ExportItem {
  uid: string
  hash: string
  event: IcsEvent
  /** for the UI */
  label: string
  icon: string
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

const appUrl = (hashPath: string) => `${location.origin}${import.meta.env.BASE_URL}#${hashPath}`

export const reminderLabel = (m: number, anyTime = false, allDayTime = '09:00') => {
  if (m === 0) return anyTime ? `At ${fmtTime(allDayTime)}` : 'At start'
  if (m % 1440 === 0) return `${m / 1440} day${m === 1440 ? '' : 's'} before`
  if (m % 60 === 0) return `${m / 60} hour${m === 60 ? '' : 's'} before`
  return `${m} min before`
}
const fmtTime = (hhmm: string) => format(parseISO(`2000-01-01T${hhmm}`), 'h:mm a')

/** Build everything that should be in the calendar for the export window. */
export function exportItems(s: Data, now = new Date()): ExportItem[] {
  const from = startOfDay(now)
  const to = addDays(from, s.calExport.daysAhead)
  const byId = new Map(s.entities.map((e) => [e.id, e]))
  const out: ExportItem[] = []

  const people = (ids: string[]) => ids.map((id) => byId.get(id)).filter((e): e is Entity => !!e && e.typeId !== 'task')

  /** "With …", pinned notes, birthday nudges — the CRM context that makes a reminder useful. */
  const context = (linked: Entity[], at: Date): string[] => {
    const lines: string[] = []
    if (linked.length) lines.push('With ' + linked.map((e) => `${lookOf(s.types, e).icon} ${e.title}`).join(', '))
    if (!s.notify.showDetails) return lines
    for (const e of linked.slice(0, 3)) {
      const pinned = s.notes.filter((n) => n.entityId === e.id && n.pinned)
      for (const n of pinned.slice(0, 2)) lines.push(`📌 ${e.title}: ${n.text}`)
      if (e.fields.birthday) {
        const b = parseISO(String(e.fields.birthday))
        let next = setYear(b, at.getFullYear())
        if (differenceInCalendarDays(next, at) < 0) next = setYear(b, at.getFullYear() + 1)
        const days = differenceInCalendarDays(next, at)
        if (days <= 14) lines.push(`🎂 ${e.title}'s birthday ${days === 0 ? 'is today' : `in ${days} day${days === 1 ? '' : 's'}`}`)
      }
    }
    return lines
  }

  const allDayAlarm = (day: Date, minutesBefore: number, text: string): IcsAlarm => {
    const at = parseISO(`${format(day, 'yyyy-MM-dd')}T${s.notify.allDayTime}`)
    return { at: new Date(at.getTime() - minutesBefore * 60000), text }
  }

  const push = (kind: ExportItem['kind'], event: IcsEvent, icon: string, label: string) =>
    out.push({ uid: event.uid, hash: hash(veventLines(event).join('\n')), event, label, icon, start: event.start, kind })

  for (const ev of s.events as CalEvent[]) {
    const start = new Date(ev.start)
    const end = new Date(ev.end)
    if (end < from || start > to) continue
    const linked = people(ev.entityIds)
    const icon = linked[0] ? lookOf(s.types, linked[0]).icon : '🗓'
    const offsets = ev.reminders ?? s.notify.defaultEvent
    const title = `${icon} ${ev.title}`
    const desc = [...context(linked, start), ...(ev.description ? ['', ev.description] : []), '', `Open in Casebook: ${appUrl('/?d=' + format(start, 'yyyy-MM-dd'))}`]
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
        url: appUrl('/?d=' + format(start, 'yyyy-MM-dd')),
        alarms: offsets.map((m) => (ev.allDay ? allDayAlarm(start, m, title) : { minutesBefore: m, text: title })),
      },
      icon,
      ev.title,
    )
  }

  if (s.calExport.includeTasks)
    for (const t of s.entities) {
      if (t.typeId !== 'task' || (!t.fields.start && !t.fields.due)) continue
      const timed = !!t.fields.start
      const start = timed ? new Date(String(t.fields.start)) : parseISO(String(t.fields.due))
      const end = timed ? new Date(start.getTime() + (Number(t.fields.duration) || 30) * 60000) : start
      if (end < from || start > to) continue
      const linked = people(linkedIds(s.links, t.id))
      const done = !!t.fields.done
      const icon = t.icon || (linked[0] ? lookOf(s.types, linked[0]).icon : '')
      const title = `${done ? '✅' : '☐'} ${icon ? icon + ' ' : ''}${t.title}`
      const offsets = done ? [] : (t.reminders ?? s.notify.defaultTask)
      const meta = [`Task${t.fields.priority === 'High' ? ' · High priority' : ''}${done ? ' · done' : ''}`]
      const desc = [...meta, ...context(linked, start), '', `Open in Casebook: ${appUrl('/entities/' + t.id)}`]
      push(
        'task',
        {
          uid: `task-${t.id}@casebook`,
          sequence: 0,
          title,
          start,
          end,
          allDay: !timed,
          description: desc.join('\n').trim(),
          url: appUrl('/entities/' + t.id),
          transparent: true,
          alarms: offsets.map((m) => (timed ? { minutesBefore: m, text: title } : allDayAlarm(start, m, title))),
        },
        icon || '✅',
        t.title,
      )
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

/** An item that merely scrolled out of the window (or out of "include tasks") isn't "removed". */
function stillExists(s: Data, uid: string) {
  const [kind, rest] = uid.split(/-(.+)/)
  const id = rest.replace(/@casebook$/, '')
  if (kind === 'event') return s.events.some((e) => e.id === id)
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
