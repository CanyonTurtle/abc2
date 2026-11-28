import { addDays, addMonths, differenceInCalendarDays, format, isLeapYear, parseISO, setYear, startOfDay } from 'date-fns'
import type { Data } from '../store'
import type { CalEvent, Cadence, Entity, PlanSession, ReviewSource, Routine, RoutineStep } from '../types'
import { eventStatus } from './outcomes'
import { buildCtx, matchesFilter, sortEntities } from './views'

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const ord = (n: number) => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th')
const timeLabel = (hhmm: string) => format(parseISO(`2000-01-01T${hhmm}`), 'h:mm a')

/* ---------- cadence ---------- */

/** First day of the period that `date` falls in. */
export function periodStart(c: Cadence, date: Date): Date {
  const d = startOfDay(date)
  if (c.unit === 'day') return d
  if (c.unit === 'week') return addDays(d, -((d.getDay() - (c.weekday ?? 0) + 7) % 7))
  const md = Math.min(Math.max(c.monthDay ?? 1, 1), 28)
  const thisMonth = new Date(d.getFullYear(), d.getMonth(), md)
  return d >= thisMonth ? thisMonth : addMonths(thisMonth, -1)
}
export const nextPeriod = (c: Cadence, start: Date) => (c.unit === 'day' ? addDays(start, 1) : c.unit === 'week' ? addDays(start, 7) : addMonths(start, 1))
export const periodKey = (d: Date) => format(d, 'yyyy-MM-dd')
/** When the routine is meant to happen in a period (its start day at the routine's time). */
export const dueAt = (c: Cadence, start: Date) => parseISO(`${periodKey(start)}T${c.time || '09:00'}`)

/** Every occurrence between two dates (for the calendar). */
export function occurrences(c: Cadence, from: Date, to: Date): Date[] {
  const out: Date[] = []
  for (let p = periodStart(c, from); p <= to && out.length < 400; p = nextPeriod(c, p)) {
    const at = dueAt(c, p)
    if (at >= from && at <= to) out.push(at)
  }
  return out
}

export function describeCadence(c: Cadence): string {
  const t = timeLabel(c.time || '09:00')
  if (c.unit === 'day') return `Every day at ${t}`
  if (c.unit === 'week') return `Every ${WEEKDAYS[c.weekday ?? 0]} at ${t}`
  return `Monthly on the ${ord(c.monthDay ?? 1)} at ${t}`
}

export function periodLabel(c: Cadence, start: Date): string {
  if (c.unit === 'day') return format(start, 'EEE, MMM d')
  if (c.unit === 'week') return `Week of ${format(start, 'MMM d')}`
  return format(start, 'MMMM yyyy')
}

export type RoutineState = 'upcoming' | 'due' | 'inProgress' | 'done'

/** Where a routine stands for the current period, and the session for it (if started). */
export function routineState(r: Routine, sessions: PlanSession[], now = new Date()) {
  const start = periodStart(r.cadence, now)
  const key = periodKey(start)
  const session = sessions.find((s) => s.routineId === r.id && s.period === key)
  const state: RoutineState = session?.completedAt ? 'done' : session ? 'inProgress' : now >= dueAt(r.cadence, start) ? 'due' : 'upcoming'
  return { state, session, start, key, next: nextPeriod(r.cadence, start) }
}

/** The last finished session before this period (for "Last time"). */
export function previousSession(r: Routine, sessions: PlanSession[], period: string) {
  return sessions
    .filter((s) => s.routineId === r.id && s.completedAt && s.period < period)
    .sort((a, b) => b.period.localeCompare(a.period))[0]
}

/* ---------- review lists ---------- */

export interface ReviewItem {
  id: string
  label: string
  sub?: string
  icon?: string
  entity?: Entity
  task?: Entity
  event?: CalEvent
}

export const SOURCES: { type: ReviewSource['type']; label: string; days?: number }[] = [
  { type: 'awaiting', label: 'Events waiting for “did it happen?”' },
  { type: 'openTasks', label: 'Open tasks: overdue or undated (carry forward)' },
  { type: 'birthdays', label: 'Upcoming birthdays', days: 21 },
  { type: 'noContact', label: 'People you haven’t seen in a while', days: 30 },
  { type: 'upcoming', label: 'Coming up on the calendar', days: 7 },
  { type: 'deadlines', label: 'Project deadlines', days: 30 },
  { type: 'view', label: 'A saved view' },
]

export function describeSource(src: ReviewSource, s: Pick<Data, 'views'>): string {
  switch (src.type) {
    case 'view':
      return `View: ${s.views.find((v) => v.id === src.viewId)?.name ?? '(deleted view)'}`
    case 'birthdays':
      return `Birthdays in the next ${src.days} days`
    case 'noContact':
      return `Not seen in ${src.days}+ days`
    case 'openTasks':
      return 'Open tasks to carry forward'
    case 'awaiting':
      return 'Did these happen?'
    case 'upcoming':
      return `Calendar, next ${src.days} days`
    case 'deadlines':
      return `Deadlines in the next ${src.days} days`
  }
}

const daysWord = (n: number) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`)

export function reviewItems(src: ReviewSource, s: Data, now = new Date()): ReviewItem[] {
  const today = startOfDay(now)
  const people = s.entities.filter((e) => e.typeId === 'person')
  switch (src.type) {
    case 'view': {
      const v = s.views.find((x) => x.id === src.viewId)
      if (!v) return []
      const ctx = buildCtx(s)
      const list = sortEntities(s.entities.filter((e) => matchesFilter(e, v.filter, ctx)), v.filter.sort, ctx)
      return list.slice(0, 50).map((e) => ({ id: e.id, label: e.title, entity: e }))
    }
    case 'birthdays': {
      const out: (ReviewItem & { n: number })[] = []
      for (const e of people) {
        const b = typeof e.fields.birthday === 'string' ? e.fields.birthday : ''
        if (b.length < 10) continue
        let d = parseISO(b)
        if (b.slice(5, 10) === '02-29' && !isLeapYear(today)) d = parseISO(`${b.slice(0, 4)}-02-28`)
        let next = setYear(d, today.getFullYear())
        if (next < today) next = setYear(d, today.getFullYear() + 1)
        const n = differenceInCalendarDays(next, today)
        if (n > src.days) continue
        const year = Number(b.slice(0, 4))
        const age = year > 1604 ? next.getFullYear() - year : 0
        out.push({ id: e.id, label: e.title, icon: '🎂', sub: `${daysWord(n)} · ${format(next, 'EEE MMM d')}${age ? ` · turns ${age}` : ''}`, entity: e, n })
      }
      return out.sort((a, b) => a.n - b.n)
    }
    case 'noContact': {
      const ctx = buildCtx(s)
      const cutoff = now.getTime() - src.days * 864e5
      return people
        .filter((e) => (ctx.lastContact.get(e.id) ?? Infinity) < cutoff) // only people you've met before
        .sort((a, b) => ctx.lastContact.get(a.id)! - ctx.lastContact.get(b.id)!)
        .slice(0, 25)
        .map((e) => ({ id: e.id, label: e.title, sub: `last seen ${format(ctx.lastContact.get(e.id)!, 'MMM d')}`, entity: e }))
    }
    case 'openTasks': {
      const key = format(today, 'yyyy-MM-dd')
      return s.entities
        .filter((t) => t.typeId === 'task' && !t.fields.done && (!t.fields.due || String(t.fields.due) < key))
        .sort((a, b) => String(a.fields.due ?? '9').localeCompare(String(b.fields.due ?? '9')))
        .map((t) => ({ id: t.id, label: t.title, sub: t.fields.due ? `was due ${format(parseISO(String(t.fields.due)), 'MMM d')}` : 'no date', task: t }))
    }
    case 'awaiting': {
      const since = addDays(today, -30).getTime()
      return s.events
        .filter((e) => Date.parse(e.start) >= since && eventStatus(e, s.eventKinds ?? [], now.getTime()) === 'awaiting')
        .sort((a, b) => a.start.localeCompare(b.start))
        .map((e) => ({ id: e.id, label: e.title, sub: format(new Date(e.start), 'EEE MMM d, h:mm a'), event: e }))
    }
    case 'upcoming': {
      const to = addDays(today, src.days + 1).getTime()
      return s.events
        .filter((e) => Date.parse(e.start) >= now.getTime() && Date.parse(e.start) < to && !e.outcome)
        .sort((a, b) => a.start.localeCompare(b.start))
        .map((e) => ({ id: e.id, label: e.title, sub: format(new Date(e.start), e.allDay ? 'EEE MMM d' : 'EEE MMM d, h:mm a'), event: e }))
    }
    case 'deadlines': {
      const out: (ReviewItem & { n: number })[] = []
      for (const e of s.entities) {
        if (e.typeId !== 'project' || !e.fields.dueDate || e.fields.status === 'Done') continue
        const n = differenceInCalendarDays(parseISO(String(e.fields.dueDate)), today)
        if (n > src.days) continue
        out.push({ id: e.id, label: e.title, sub: n < 0 ? `overdue by ${-n} days` : `due ${daysWord(n)}`, entity: e, n })
      }
      return out.sort((a, b) => a.n - b.n)
    }
  }
}

/* ---------- starter routines ---------- */

let n = 0
const step = (kind: RoutineStep['kind'], title: string, guidance: string, extra: Partial<RoutineStep> = {}): RoutineStep => ({
  id: `s${++n}-${Math.random().toString(36).slice(2, 6)}`,
  kind,
  title,
  guidance,
  ...extra,
})

export interface RoutineTemplate {
  name: string
  icon: string
  color: string
  blurb: string
  cadence: Cadence
  steps: () => RoutineStep[]
}

export const TEMPLATES: RoutineTemplate[] = [
  {
    name: 'Weekly planning',
    icon: '🧭',
    color: '#2f7dd1',
    blurb: 'Review last week, carry tasks forward, plan around goals and people.',
    cadence: { unit: 'week', weekday: 0, time: '19:00' },
    steps: () => [
      step('lastTime', 'Last week’s plan', 'What got done? For what didn’t, ask why: wrong plan, wrong time, or not that important?'),
      step('reflect', 'How did last week go?', 'Wins, misses, and anything you learned about how you work best.'),
      step('review', 'Did these happen?', 'Record what happened so your goals and case files stay honest.', { source: { type: 'awaiting' } }),
      step('review', 'Carry forward', 'For each open task: do it this week (give it a day), drop it, or keep it for later.', { source: { type: 'openTasks' } }),
      step('review', 'Birthdays coming up', 'Gift? Card? Plans? Add a task now so it doesn’t sneak up on you.', { source: { type: 'birthdays', days: 21 } }),
      step('review', 'Reach out', 'Who would you like to connect with this week? Schedule time or add a task to reach out.', {
        source: { type: 'noContact', days: 30 },
      }),
      step('goals', 'Goals', 'For each goal: where are you, and what specifically will you do this week to move it? Schedule it.'),
      step('review', 'The week ahead', 'Look over what’s scheduled. Anything to prepare, confirm or move?', { source: { type: 'upcoming', days: 7 } }),
      step('reflect', 'This week’s focus', 'What’s the one thing that would make this week a win?'),
    ],
  },
  {
    name: 'Monthly review',
    icon: '🗓️',
    color: '#8a56cc',
    blurb: 'Step back: goals, deadlines and people over the next month.',
    cadence: { unit: 'month', monthDay: 1, time: '19:00' },
    steps: () => [
      step('lastTime', 'Last month’s plan', 'What came of last month’s plan?'),
      step('reflect', 'Looking back', 'What went well this month? What would you do differently?'),
      step('goals', 'Goals', 'Are these still the right goals and targets? What’s the plan for this month?'),
      step('review', 'Deadlines', 'Which projects need time blocked this month?', { source: { type: 'deadlines', days: 45 } }),
      step('review', 'Birthdays this month', 'Plan gifts and celebrations early.', { source: { type: 'birthdays', days: 45 } }),
      step('reflect', 'This month’s intention', 'One sentence: what is this month about?'),
    ],
  },
  {
    name: 'Gift planning',
    icon: '🎁',
    color: '#d14545',
    blurb: 'Never miss a birthday: plan gifts a few weeks ahead.',
    cadence: { unit: 'month', monthDay: 1, time: '20:00' },
    steps: () => [
      step('review', 'Birthdays in the next 6 weeks', 'Check their notes for gift ideas, then add a task to buy or make something.', {
        source: { type: 'birthdays', days: 42 },
      }),
      step('checklist', 'Before you finish', 'A few things that are easy to forget.', { items: ['Cards to mail?', 'Anything to order online (shipping time)?', 'Budget check'] }),
    ],
  },
]
