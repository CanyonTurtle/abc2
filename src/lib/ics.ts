/**
 * Minimal iCalendar (RFC 5545) writer for one-way export to Apple/Google/Outlook calendars.
 * Only what we need: VEVENT with VALARMs, timed or all-day.
 */

export interface IcsAlarm {
  /** minutes before start (0 = at start); ignored when `at` is given */
  minutesBefore?: number
  /** absolute fire time (used for all-day items, which have no time of day) */
  at?: Date
  text: string
}

export interface IcsEvent {
  uid: string
  sequence: number
  title: string
  start: Date
  end: Date
  allDay?: boolean
  location?: string
  description?: string
  url?: string
  alarms: IcsAlarm[]
  /** shown as free time (tasks) instead of busy (events) */
  transparent?: boolean
}

const pad = (n: number) => String(n).padStart(2, '0')
const utc = (d: Date) =>
  `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
const dateOnly = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`

/** Escape TEXT values: backslash, semicolon, comma, newline. */
export const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')

/** Fold content lines at 75 octets (UTF-8), continuing with a single space. */
export function fold(line: string): string {
  const enc = new TextEncoder()
  if (enc.encode(line).length <= 75) return line
  const out: string[] = []
  let cur = ''
  let bytes = 0
  for (const ch of line) {
    const b = enc.encode(ch).length
    const limit = out.length === 0 ? 75 : 74 // continuation lines start with a space
    if (bytes + b > limit) {
      out.push(cur)
      cur = ''
      bytes = 0
    }
    cur += ch
    bytes += b
  }
  out.push(cur)
  return out.join('\r\n ')
}

/** The VEVENT body lines, without DTSTAMP/SEQUENCE — used both for output and for change detection. */
export function veventLines(e: IcsEvent): string[] {
  const lines = [`UID:${e.uid}`]
  if (e.allDay) {
    const endDay = new Date(e.end)
    if (dateOnly(endDay) === dateOnly(e.start)) endDay.setDate(endDay.getDate() + 1) // DTEND is exclusive
    lines.push(`DTSTART;VALUE=DATE:${dateOnly(e.start)}`, `DTEND;VALUE=DATE:${dateOnly(endDay)}`)
  } else {
    lines.push(`DTSTART:${utc(e.start)}`, `DTEND:${utc(e.end)}`)
  }
  lines.push(`SUMMARY:${esc(e.title)}`)
  if (e.location) lines.push(`LOCATION:${esc(e.location)}`)
  if (e.description) lines.push(`DESCRIPTION:${esc(e.description)}`)
  if (e.url) lines.push(`URL;VALUE=URI:${e.url}`)
  lines.push('STATUS:CONFIRMED', `TRANSP:${e.transparent ? 'TRANSPARENT' : 'OPAQUE'}`)
  for (const a of e.alarms) {
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(a.text)}`)
    if (a.at) lines.push(`TRIGGER;VALUE=DATE-TIME:${utc(a.at)}`)
    else lines.push(`TRIGGER:${a.minutesBefore ? `-PT${a.minutesBefore}M` : 'PT0M'}`)
    lines.push('END:VALARM')
  }
  return lines
}

export function buildCalendar(events: IcsEvent[], name = 'Casebook', now = new Date()): string {
  const out = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Casebook//Planner export//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(name)}`,
  ]
  for (const e of events) {
    const body = veventLines(e)
    out.push('BEGIN:VEVENT', body[0], `DTSTAMP:${utc(now)}`, `LAST-MODIFIED:${utc(now)}`, `SEQUENCE:${e.sequence}`, ...body.slice(1), 'END:VEVENT')
  }
  out.push('END:VCALENDAR')
  return out.map(fold).join('\r\n') + '\r\n'
}

/** Small, fast, stable string hash (FNV-1a, 32-bit) for change detection. */
export function hash(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}
