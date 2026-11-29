import { allOccurrences, describeRepeat, nextOccurrence, occurrenceStarts } from './repeat'
import { addDays, differenceInCalendarDays, format, parseISO, startOfDay } from 'date-fns'
import type { Data } from '../store'
import type { CalEvent, Cadence, Entity, PlanSession, Repeat, ReviewSource, Routine, RoutineStep } from '../types'
import { eventStatus } from './outcomes'
import { upcomingOccasions, whenLabel, yearsLabel } from './occasions'
import { buildCtx, matchesFilter, sortEntities } from './views'

const timeLabel = (hhmm: string) => format(parseISO(`2000-01-01T${hhmm}`), 'h:mm a')

/* ---------- schedule (a repeat rule, like repeating events) ---------- */

/** A routine's schedule: its rule, the first occurrence and its time of day. Older routines had a cadence. */
export function routineSchedule(r: Routine): { rule: Repeat; first: Date; time: string } {
  if (r.repeat && r.first) {
    const time = r.repeat.time || '09:00'
    return { rule: r.repeat, first: parseISO(`${r.first}T${time}`), time }
  }
  return scheduleFromCadence(r.cadence ?? { unit: 'week', weekday: 0, time: '19:00' })
}

/** The repeat rule for a cadence, first occurring on a date long past (sessions are keyed by date, as before). */
export function scheduleFromCadence(c: Cadence): { rule: Repeat; first: Date; time: string } {
  const time = c.time || '09:00'
  const rule: Repeat =
    c.unit === 'day'
      ? { every: 'day', interval: 1, time }
      : c.unit === 'week'
        ? { every: 'week', interval: 1, days: [c.weekday ?? 0], time }
        : { every: 'month', interval: 1, monthDay: Math.min(Math.max(c.monthDay ?? 1, 1), 28), time }
  let first = new Date(2024, 0, 1)
  if (c.unit === 'week') first = addDays(first, ((c.weekday ?? 0) - first.getDay() + 7) % 7)
  if (c.unit === 'month') first = new Date(2024, 0, rule.monthDay!)
  return { rule, first: parseISO(`${periodKey(first)}T${time}`), time }
}
/** Save a schedule on a routine (dropping the old cadence). */
export const withSchedule = (r: Routine, rule: Repeat, first: Date, time: string): Routine => ({
  ...r,
  cadence: undefined,
  repeat: { ...rule, time },
  first: periodKey(first),
})

export const periodKey = (d: Date) => format(d, 'yyyy-MM-dd')

/** Every occurrence between two dates (for the calendar and the planner). */
export function occurrences(r: Routine, from: Date, to: Date): Date[] {
  const { rule, first } = routineSchedule(r)
  return occurrenceStarts(rule, first, from, to, 400)
}

/** "Every Sunday at 7:00 PM", "Every 2 weeks on Sun at 7:00 PM" */
export function describeSchedule(r: Routine): string {
  const { rule, first, time } = routineSchedule(r)
  return `${describeRepeat({ ...rule, time: undefined }, first)} at ${timeLabel(time)}`
}

/** What a session is called: "Week of Dec 6", "December 2026"… */
export function periodLabel(r: Routine, start: Date): string {
  const every = routineSchedule(r).rule.every
  if (every === 'day') return format(start, 'EEE, MMM d')
  if (every === 'week') return `Week of ${format(start, 'MMM d')}`
  if (every === 'month') return format(start, 'MMMM yyyy')
  return format(start, 'yyyy')
}

export type RoutineState = 'upcoming' | 'due' | 'inProgress' | 'done'

/**
 * Where a routine stands: the latest occurrence that has come round (and its session, if started)
 * is current until the next one; before the first, it's upcoming.
 */
export function routineState(r: Routine, sessions: PlanSession[], now = new Date()) {
  const { rule, first } = routineSchedule(r)
  const span = { day: 2, week: 8, month: 32, year: 367 }[rule.every] * Math.max(1, rule.interval || 1)
  const past = occurrenceStarts(rule, first, addDays(now, -span), now)
  const next = nextOccurrence(rule, first, now)
  const last = past[past.length - 1]
  if (!last) {
    const start = next ?? first
    return { state: 'upcoming' as RoutineState, session: undefined, start, key: periodKey(start), next: next ?? first }
  }
  const key = periodKey(last)
  const session = sessions.find((s) => s.routineId === r.id && s.period === key)
  const state: RoutineState = session?.completedAt ? 'done' : session ? 'inProgress' : 'due'
  return { state, session, start: last, key, next: next ?? last }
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
  { type: 'birthdays', label: 'Birthdays & special days', days: 21 },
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
      return `Birthdays & special days, next ${src.days} days`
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
    case 'birthdays':
      // birthdays and important dates (anniversaries…)
      return upcomingOccasions(s.entities, s.types, today, src.days).map((o) => ({
        id: o.key,
        label: o.entity.title,
        icon: o.icon,
        sub: `${o.birthday ? 'birthday' : o.text} ${whenLabel(o)}${yearsLabel(o) ? ` · ${yearsLabel(o)}` : ''}`,
        entity: o.entity,
      }))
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
      return allOccurrences(s.events)
        .filter((e) => Date.parse(e.start) >= since && eventStatus(e, s.eventKinds ?? [], now.getTime()) === 'awaiting')
        .sort((a, b) => a.start.localeCompare(b.start))
        .map((e) => ({ id: e.id, label: e.title, sub: format(new Date(e.start), 'EEE MMM d, h:mm a'), event: e }))
    }
    case 'upcoming': {
      const to = addDays(today, src.days + 1).getTime()
      return allOccurrences(s.events)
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
      step('review', 'Birthdays & special days', 'Gift? Card? Plans? Add a task now so it doesn’t sneak up on you.', { source: { type: 'birthdays', days: 21 } }),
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
