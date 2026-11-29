import { addDays, format, getDaysInMonth, parseISO, startOfDay } from 'date-fns'
import type { CalEvent, Entity, Repeat, RepeatEvery } from '../types'

/**
 * Repeating events and tasks.
 *
 * An event series is one record with a `repeat` rule; its start/end are the first occurrence.
 * Occurrences are generated, never stored, with the id `${seriesId}~${yyyy-MM-dd}` (the original
 * date). Changing one occurrence (an outcome, a move, an edit, a delete) stores an *exception*: a
 * separate record with that same id, `seriesId` and `occurrence` set, so code that saves an
 * occurrence creates its exception without knowing about series, and two devices marking
 * different occurrences never overwrite each other (sync is last-writer-wins per record).
 *
 * A repeating task carries the rule itself; ticking it off creates the next task (see the store).
 */

export const dateKey = (d: Date) => format(d, 'yyyy-MM-dd')
const DAY = 86400000

/** "abc~2026-12-07" → { seriesId: 'abc', occurrence: '2026-12-07' } */
export function splitOccurrenceId(id: string): { seriesId: string; occurrence: string } | null {
  const i = id.lastIndexOf('~')
  if (i < 1) return null
  const occurrence = id.slice(i + 1)
  return /^\d{4}-\d{2}-\d{2}$/.test(occurrence) ? { seriesId: id.slice(0, i), occurrence } : null
}
export const occurrenceId = (seriesId: string, date: string) => `${seriesId}~${date}`

/** A date with `time`'s hours and minutes (local time, so it holds across DST changes). */
const at = (day: Date, time: Date) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.getHours(), time.getMinutes(), time.getSeconds())

/**
 * Occurrence start times of `rule` for a series whose first occurrence is `first`, from `from` to
 * `to` (inclusive). Stops at the rule's end (until / count) and after `max` occurrences.
 */
export function occurrenceStarts(rule: Repeat, first: Date, from: Date, to: Date, max = 3000): Date[] {
  const out: Date[] = []
  const interval = Math.max(1, Math.floor(rule.interval || 1))
  const until = rule.until ? parseISO(rule.until + 'T23:59:59') : null
  const end = until && until < to ? until : to
  const firstDay = startOfDay(first)
  // with a count we must start counting at the beginning; otherwise jump close to `from`
  const counting = !!rule.count
  let n = 0 // occurrences generated (for count)
  const emit = (d: Date) => {
    if (d < first) return true
    if (counting && n >= rule.count!) return false
    n++
    if (d >= from && d <= end) out.push(d)
    return d <= end && out.length < max
  }
  const skipPeriods = (periodDays: number) => (counting ? 0 : Math.max(0, Math.floor((from.getTime() - firstDay.getTime()) / DAY / periodDays) - 1))

  switch (rule.every) {
    case 'day': {
      for (let k = skipPeriods(interval); ; k++) if (!emit(at(addDays(firstDay, k * interval), first))) break
      break
    }
    case 'week': {
      const days = [...new Set(rule.days?.length ? rule.days : [first.getDay()])].sort((a, b) => a - b)
      const week0 = addDays(firstDay, -firstDay.getDay()) // Sunday of the first week
      for (let w = skipPeriods(7 * interval); ; w++) {
        let more = true
        for (const d of days) {
          more = emit(at(addDays(week0, w * 7 * interval + d), first))
          if (!more) break
        }
        if (!more) break
      }
      break
    }
    case 'month': {
      const md = rule.monthDay ?? first.getDate()
      const skip = counting ? 0 : Math.max(0, Math.floor(((from.getFullYear() - first.getFullYear()) * 12 + from.getMonth() - first.getMonth()) / interval) - 1)
      for (let m = skip; ; m++) {
        const month = new Date(first.getFullYear(), first.getMonth() + m * interval, 1)
        const day = new Date(month.getFullYear(), month.getMonth(), Math.min(md, getDaysInMonth(month)))
        if (!emit(at(day, first))) break
      }
      break
    }
    case 'year': {
      const skip = counting ? 0 : Math.max(0, Math.floor((from.getFullYear() - first.getFullYear()) / interval) - 1)
      for (let y = skip; ; y++) {
        const year = first.getFullYear() + y * interval
        const day = new Date(year, first.getMonth(), Math.min(first.getDate(), getDaysInMonth(new Date(year, first.getMonth(), 1))))
        if (!emit(at(day, first))) break
      }
      break
    }
  }
  return out
}

/** The first occurrence strictly after `after` (for the next repeating task), or null when the rule has ended. */
export function nextOccurrence(rule: Repeat, first: Date, after: Date): Date | null {
  const from = new Date(after.getTime() + 1)
  return occurrenceStarts(rule, first, from, new Date(from.getTime() + 3 * 366 * DAY), 1)[0] ?? null
}

/**
 * Every event as it appears on the calendar: plain events as they are, and each series expanded into
 * its occurrences between `from` and `to` (exceptions in place of the occurrences they change;
 * deleted ones left out). Series records and exceptions themselves aren't returned.
 */
export function expandEvents(events: CalEvent[], from: Date, to: Date): CalEvent[] {
  const exceptions = new Map<string, CalEvent>()
  const series = new Set<string>()
  for (const e of events) {
    if (e.seriesId) exceptions.set(e.id, e)
    if (e.repeat && !e.seriesId) series.add(e.id)
  }
  const out: CalEvent[] = []
  // an exception may have moved a few weeks away from its original date
  const margin = 35 * DAY
  const genFrom = new Date(from.getTime() - margin)
  const genTo = new Date(to.getTime() + margin)
  for (const e of events) {
    // exceptions come out with their series; an occurrence without its series in the list is already
    // expanded, so expanding twice is harmless
    if (e.seriesId) {
      if (!series.has(e.seriesId) && !e.skipped) out.push(e)
      continue
    }
    if (!e.repeat) {
      out.push(e)
      continue
    }
    const first = new Date(e.start)
    const dur = Date.parse(e.end) - first.getTime()
    for (const s of occurrenceStarts(e.repeat, first, genFrom, genTo)) {
      const key = dateKey(s)
      const id = occurrenceId(e.id, key)
      const ex = exceptions.get(id)
      if (ex?.skipped) continue
      const occ: CalEvent = ex ?? {
        ...e,
        id,
        start: s.toISOString(),
        end: new Date(s.getTime() + dur).toISOString(),
        repeat: undefined,
        seriesId: e.id,
        occurrence: key,
        // outcomes belong to occurrences, never to the series
        outcome: undefined,
        outcomeBy: undefined,
        outcomeNote: undefined,
      }
      if (Date.parse(occ.end) >= from.getTime() && Date.parse(occ.start) <= to.getTime()) out.push(occ)
    }
  }
  return out
}

/** How far around today occurrences are generated for the app as a whole. */
export const WINDOW_PAST_DAYS = 400
export const WINDOW_FUTURE_DAYS = 400

let cache: { events: CalEvent[]; day: string; out: CalEvent[] } | null = null
/** Every event as it appears on the calendar, about a year either side of today (memoized). */
export function allOccurrences(events: CalEvent[], now = new Date()): CalEvent[] {
  const day = dateKey(now)
  if (cache && cache.events === events && cache.day === day) return cache.out
  const today = startOfDay(now)
  const out = expandEvents(events, addDays(today, -WINDOW_PAST_DAYS), addDays(today, WINDOW_FUTURE_DAYS))
  cache = { events, day, out }
  return out
}

/* ---------- describing and choosing rules ---------- */

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const WEEKDAY_SHORT = SHORT
const UNIT: Record<RepeatEvery, string> = { day: 'day', week: 'week', month: 'month', year: 'year' }
const ordinal = (n: number) => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th')
const isWeekdays = (days?: number[]) => !!days && days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d))

/** "Every week on Mon, Wed", "Every 2 months on the 15th", "Every weekday until Mar 1". */
export function describeRepeat(rule: Repeat, first: Date): string {
  const n = Math.max(1, rule.interval || 1)
  const every = n === 1 ? `Every ${UNIT[rule.every]}` : `Every ${n} ${UNIT[rule.every]}s`
  let text = every
  if (rule.every === 'day' && n === 1) text = 'Every day'
  if (rule.every === 'week') {
    const days = rule.days?.length ? rule.days : [first.getDay()]
    if (n === 1 && isWeekdays(days)) text = 'Every weekday'
    else if (n === 1 && days.length === 1) text = `Every ${WEEKDAYS[days[0]]}`
    else text = `${every} on ${[...days].sort((a, b) => a - b).map((d) => SHORT[d]).join(', ')}`
  }
  if (rule.every === 'month') text = `${every} on the ${ordinal(rule.monthDay ?? first.getDate())}`
  if (rule.every === 'year') text = `${every} on ${format(first, 'MMM d')}`
  if (rule.until) text += `, until ${format(parseISO(rule.until), 'MMM d, yyyy')}`
  else if (rule.count) text += `, ${rule.count} times`
  return text
}

export type RepeatPreset = 'none' | 'day' | 'weekdays' | 'week' | 'month' | 'year' | 'custom'

/** The ready-made choices, for a series starting on `first`. */
export function presetRule(p: RepeatPreset, first: Date): Repeat | undefined {
  switch (p) {
    case 'none':
      return undefined
    case 'day':
      return { every: 'day', interval: 1 }
    case 'weekdays':
      return { every: 'week', interval: 1, days: [1, 2, 3, 4, 5] }
    case 'week':
      return { every: 'week', interval: 1, days: [first.getDay()] }
    case 'month':
      return { every: 'month', interval: 1, monthDay: first.getDate() }
    case 'year':
      return { every: 'year', interval: 1 }
    case 'custom':
      return { every: 'week', interval: 1, days: [first.getDay()] }
  }
}

/** Which preset a rule is (custom when it has an interval, an end, or other days). */
export function presetOf(rule: Repeat | undefined, first: Date): RepeatPreset {
  if (!rule) return 'none'
  if (rule.interval > 1 || rule.until || rule.count) return 'custom'
  if (rule.every === 'day') return 'day'
  if (rule.every === 'week') {
    if (isWeekdays(rule.days)) return 'weekdays'
    const days = rule.days?.length ? rule.days : [first.getDay()]
    return days.length === 1 && days[0] === first.getDay() ? 'week' : 'custom'
  }
  if (rule.every === 'month') return (rule.monthDay ?? first.getDate()) === first.getDate() ? 'month' : 'custom'
  return 'year'
}

export function presetLabels(first: Date): { v: RepeatPreset; label: string }[] {
  return [
    { v: 'none', label: 'Doesn’t repeat' },
    { v: 'day', label: 'Every day' },
    { v: 'weekdays', label: 'Every weekday (Mon–Fri)' },
    { v: 'week', label: `Every week on ${WEEKDAYS[first.getDay()]}` },
    { v: 'month', label: `Every month on the ${ordinal(first.getDate())}` },
    { v: 'year', label: `Every year on ${format(first, 'MMM d')}` },
    { v: 'custom', label: 'Custom…' },
  ]
}

/** Move a rule's weekdays / day of month along with a series that moved by `days` days. */
export function shiftRule(rule: Repeat, days: number, newFirst: Date): Repeat {
  if (!days) return rule
  if (rule.every === 'week' && rule.days?.length) return { ...rule, days: rule.days.map((d) => (((d + days) % 7) + 7) % 7) }
  if (rule.every === 'month') return { ...rule, monthDay: newFirst.getDate() }
  return rule
}

/** How many occurrences a rule has before `date` (to keep a count right when a series is split). */
export function countBefore(rule: Repeat, first: Date, date: Date): number {
  return occurrenceStarts({ ...rule, count: undefined }, first, first, new Date(date.getTime() - 1)).length
}

/**
 * Previews of a repeating task's later repeats between `from` and `to` (they aren't tasks yet: the
 * next one is created when this one is ticked off). Each is the start time (the rule's time of day,
 * or 9:00 when the task has none).
 */
export function taskPreviews(t: Entity, from: Date, to: Date): Date[] {
  const rule = t.repeat
  if (!rule || t.fields.done) return []
  const start = typeof t.fields.start === 'string' && t.fields.start ? new Date(t.fields.start) : null
  const due = typeof t.fields.due === 'string' && t.fields.due ? parseISO(t.fields.due) : null
  const day = start ?? due
  if (!day) return []
  const [h, m] = (rule.time ?? (start ? format(start, 'HH:mm') : '09:00')).split(':').map(Number)
  const own = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m)
  const ownKey = dateKey(own)
  // with a count, this task is the first of what's left
  return occurrenceStarts(rule, own, from, to).filter((d) => dateKey(d) > ownKey)
}
