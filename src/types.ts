export type FieldType =
  | 'text'
  | 'longtext'
  | 'number'
  | 'date'
  | 'select'
  | 'checkbox'
  | 'url'
  | 'phone'
  | 'email'
  /** ordered, labeled lists; the first entry is the preferred one */
  | 'phones'
  | 'emails'
  | 'list'
  /** labeled dates that come round every year (anniversaries…) */
  | 'dates'
  /** a set of tags (ids of Tag records) */
  | 'tags'
  /** one person (the id of a Person record), e.g. a task's assignee */
  | 'person'

export interface FieldDef {
  key: string
  label: string
  type: FieldType
  options?: string[]
  /** hidden from generic field editors (managed by specialised UI) */
  system?: boolean
  /** part of a built-in type's data model: can't be renamed, retyped or deleted (it can be hidden) */
  core?: boolean
  /** what the app uses a core field for, shown in the type editor */
  hint?: string
  /** not shown on records (the data is kept) */
  hidden?: boolean
  /** list fields: suggested labels, e.g. mobile / home / work */
  labels?: string[]
}

/** One entry of a list field, e.g. { label: 'mobile', value: '+1 555 0142' }. */
export interface ListEntry {
  label: string
  value: string
}

/** Where an imported record came from, and what the import wrote (to tell later edits apart). */
export interface EntitySource {
  kind: 'vcard'
  /** the contact's UID (or a fingerprint of it when the file has none) */
  id: string
  importedAt: string
  /** contact-owned values as last imported */
  snap: Record<string, FieldValue>
}

export interface EntityType {
  /** added by an import (or `demo` for the demo data); the whole batch can be removed at once */
  batch?: string
  id: string
  name: string
  plural: string
  icon: string
  color: string
  builtin?: boolean
  fields: FieldDef[]
  updatedAt?: string
}

/** One import (e.g. a contacts file), so it can be undone. Kept on the device that ran it. */
export interface ImportBatch {
  id: string
  name: string
  at: string
  /** records created */
  added: number
  /** existing records updated */
  updated: number
}

export type FieldValue = string | number | boolean | null | undefined | ListEntry[] | string[]

/** A label you can put on any record through a Tags field; shared by every space, like types. */
export interface Tag {
  /** added by an import (or `demo` for the demo data) */
  batch?: string
  id: string
  name: string
  /** optional emoji */
  icon?: string
  color: string
  updatedAt?: string
}

export interface Entity {
  /** added by an import (or `demo` for the demo data); the whole batch can be removed at once */
  batch?: string
  id: string
  typeId: string
  title: string
  fields: Record<string, FieldValue>
  tags: string[]
  createdAt: string
  updatedAt: string
  archived?: boolean
  /** per-record emoji, overrides the type's icon */
  icon?: string
  /** per-record color, overrides the type's color */
  color?: string
  /** tasks: minutes before start (or before the "any time" hour on the due day); undefined = default */
  reminders?: number[]
  /** which space (storage source) this record lives in; undefined = this device only */
  space?: string
  /** contacts this record was imported from */
  sources?: EntitySource[]
  /** tasks: repeats; ticking it off creates the next one (which takes this rule over) */
  repeat?: Repeat
  /** tasks: the next task created when this one was ticked off */
  repeatedTo?: string
}

export interface Note {
  /** added by an import (or `demo` for the demo data); the whole batch can be removed at once */
  batch?: string
  id: string
  entityId: string
  text: string
  createdAt: string
  pinned?: boolean
  updatedAt?: string
  space?: string
}

/**
 * How an event kind treats "did it happen?":
 * - required: counts only once you mark it happened (workouts);
 * - auto: counts once it's past, unless you mark it cancelled or missed (routine meetings);
 * - log: a record of something done (a meal, a reading); no outcome to track.
 */
export type OutcomeMode = 'required' | 'auto' | 'log'

/** A kind of event (Workout, Time together, Food log…) with its own look and fields. */
export interface EventKind {
  /** added by an import (or `demo` for the demo data); the whole batch can be removed at once */
  batch?: string
  id: string
  name: string
  icon: string
  color: string
  fields: FieldDef[]
  outcome: OutcomeMode
  /**
   * Check-ins: quick logs of a habit (always happened, instant), kept off the schedule and the
   * calendar; they show on goals and Today's tally. See src/lib/checkins.ts.
   */
  checkin?: boolean
  updatedAt?: string
}

export type EventOutcome = 'happened' | 'cancelled' | 'missed'

export interface CalEvent {
  /** added by an import (or `demo` for the demo data); the whole batch can be removed at once */
  batch?: string
  id: string
  title: string
  /** ISO datetime */
  start: string
  /** ISO datetime */
  end: string
  allDay?: boolean
  location?: string
  description?: string
  entityIds: string[]
  /** minutes before start to notify; undefined = use the default, [] = no reminders */
  reminders?: number[]
  updatedAt?: string
  space?: string
  /** event kind id */
  kind?: string
  /** values for the kind's fields */
  fields?: Record<string, FieldValue>
  /** what happened; unset = planned (or, for kinds that don't need it, happened once past) */
  outcome?: EventOutcome
  /** for cancellations: who called it off */
  outcomeBy?: 'me' | 'them'
  outcomeNote?: string
  /** the cancelled/missed event this one makes up for */
  rescheduledFrom?: string
  /** makes this event a series: start/end are its first occurrence */
  repeat?: Repeat
  /**
   * An exception to a series (one occurrence you changed, marked or deleted). Its id is
   * `${seriesId}~${occurrence}`, the same id the generated occurrence has.
   */
  seriesId?: string
  /** the occurrence's original date (yyyy-MM-dd), which identifies it within the series */
  occurrence?: string
  /** an occurrence that was deleted from its series */
  skipped?: boolean
}

export type RepeatEvery = 'day' | 'week' | 'month' | 'year'

/** How an event or task repeats. */
export interface Repeat {
  every: RepeatEvery
  /** every N days/weeks/… (1 = every) */
  interval: number
  /** weekly: weekdays, 0 = Sunday … 6 = Saturday (defaults to the first occurrence's day) */
  days?: number[]
  /** monthly: day of the month (defaults to the first occurrence's day; 31 = the last day in short months) */
  monthDay?: number
  /** last date with an occurrence (yyyy-MM-dd), inclusive */
  until?: string
  /** number of occurrences in all */
  count?: number
  /** tasks: the series' time of day ('HH:mm') and length, when its tasks go on the timeline */
  time?: string
  duration?: number
}

/** Undirected link between two entities */
export interface Link {
  /** added by an import (or `demo` for the demo data); the whole batch can be removed at once */
  batch?: string
  id: string
  a: string
  b: string
  updatedAt?: string
  space?: string
}

export interface GoalLog {
  /** added by an import (or `demo` for the demo data); the whole batch can be removed at once */
  batch?: string
  id: string
  goalId: string
  /** yyyy-MM-dd */
  date: string
  value: number
  note?: string
  updatedAt?: string
  space?: string
}

export type GoalPeriod = 'day' | 'week' | 'month' | 'total'
/**
 * manual check-ins; events linked to the goal; completed linked tasks; events of a kind (counted, or a
 * field summed, e.g. miles); new records of a type (e.g. people you've met)
 */
export type GoalSource = 'manual' | 'events' | 'tasks' | 'kind' | 'records'
export type GoalWidget = 'progress' | 'streak' | 'chart'

/* ---------- saved filter views ---------- */

export type CondOp =
  | 'contains'
  | 'is'
  | 'isNot'
  | 'empty'
  | 'notEmpty'
  | 'eq'
  | 'gt'
  | 'lt'
  | 'before'
  | 'after'
  | 'nextDays'
  | 'pastDays'
  | 'yearlyWithin'
  | 'checked'
  | 'unchecked'
  | 'olderThan'
  | 'within'
  /** tags: includes / doesn't include the tag whose id is the value */
  | 'has'
  | 'lacks'

export interface Condition {
  id: string
  /** a field key, or a pseudo-field: _title, _notes, _lastContact */
  field: string
  op: CondOp
  value?: string
}

export type SortKey = 'updated' | 'title' | 'lastContact' | 'nextEvent'

export interface ViewFilter {
  /** empty = every type */
  types: string[]
  conditions: Condition[]
  match: 'all' | 'any'
  /** only records linked to any of these */
  linkedTo: string[]
  includeDone?: boolean
  sort?: SortKey
  /** only records in these spaces (empty/undefined = all) */
  spaces?: string[]
}

export interface SavedView {
  /** added by an import (or `demo` for the demo data); the whole batch can be removed at once */
  batch?: string
  id: string
  name: string
  icon: string
  color: string
  filter: ViewFilter
  updatedAt?: string
}

/* ---------- notifications ---------- */

export interface NotifySettings {
  /** user turned notifications on in Settings (permission must also be granted) */
  enabled: boolean
  defaultEvent: number[]
  defaultTask: number[]
  /** time used for all-day events and "any time" tasks, HH:mm */
  allDayTime: string
  digest: boolean
  digestTime: string
  /** show pinned notes, birthdays and other personal details in notification text */
  showDetails: boolean
  /** keep reminders on screen until dismissed */
  sticky: boolean
  snoozeMinutes: number
}

/** What was last written to the user's calendar, per exported item (by UID). */
export interface CalExportState {
  /** user dismissed the "save to calendar" callout */
  off?: boolean
  daysAhead: number
  includeTasks: boolean
  /** birthdays & important dates as yearly all-day calendar entries (default on) */
  occasions?: boolean
  lastAt: string | null
  items: Record<string, { h: string; seq: number; start: string; title: string }>
}

/** Google Calendar sync settings and bookkeeping. */
export interface GcalState {
  /** OAuth client ID (from Google Cloud); falls back to the build-time VITE_GOOGLE_CLIENT_ID */
  clientId: string
  /** the user connected sync (stays true across token expiry) */
  connected: boolean
  calendarId: string | null
  email: string | null
  lastSync: string | null
  /** what Google currently holds, per item UID */
  synced: Record<string, { h: string; start: string; title: string }>
}

/* ---------- spaces & sync ---------- */

/** A day's plan note. */
export interface DayNote {
  /** added by an import (or `demo` for the demo data); the whole batch can be removed at once */
  batch?: string
  text: string
  updatedAt?: string
  space?: string
}

/**
 * A storage source. "local" keeps records on this device only; a Google space keeps them in that
 * account's Drive (hidden app folder) and its Casebook calendar. Sign in to a shared account to share.
 */
export interface Space {
  id: string
  name: string
  icon: string
  color: string
  kind: 'local' | 'google'
  email?: string
  /** used by more than one person: keep private context out of it */
  shared?: boolean
  /** sync records via Google Drive */
  drive: boolean
  /** mirror events & tasks to a Casebook calendar in this account */
  calendar: boolean
  calendarId?: string | null
  calSynced?: Record<string, { h: string; start: string; title: string }>
  /** where this device left off reading changes from the space's calendar (device-only) */
  calPull?: { cal: string; token: string }
  driveFileId?: string | null
  lastDataSync?: string | null
  lastCalSync?: string | null
  /** when name/icon/color/shared last changed (these sync, latest change wins) */
  metaUpdatedAt?: string
}

/** A deletion (or move away) that must reach other devices: collection:id → when, and from which space. */
export type Tombstones = Record<string, { at: string; space: string }>

/* ---------- routines: structured planning on a cadence ---------- */

export interface Cadence {
  unit: 'day' | 'week' | 'month'
  /** week: 0 = Sunday … 6 = Saturday */
  weekday?: number
  /** month: 1–28 */
  monthDay?: number
  /** HH:MM */
  time: string
}

/** Where a review step's list comes from. */
export type ReviewSource =
  | { type: 'view'; viewId: string }
  | { type: 'birthdays'; days: number }
  | { type: 'noContact'; days: number }
  | { type: 'openTasks' }
  | { type: 'awaiting' }
  | { type: 'upcoming'; days: number }
  | { type: 'deadlines'; days: number }

export type StepKind = 'reflect' | 'checklist' | 'review' | 'goals' | 'lastTime' | 'schedule'

export interface RoutineStep {
  id: string
  kind: StepKind
  title: string
  /** the "handbook" text: what to consider and why */
  guidance?: string
  /** checklist items */
  items?: string[]
  /** review: what to list */
  source?: ReviewSource
  /** scheduling: the event kinds it offers (all when unset) */
  kinds?: string[]
}

export interface Routine {
  batch?: string
  id: string
  name: string
  icon: string
  color: string
  /** older routines: their schedule before routines used repeat rules (read through routineSchedule) */
  cadence?: Cadence
  /** when it happens: the rule (its `time` is the time of day) from the first date on */
  repeat?: Repeat
  /** first occurrence (yyyy-MM-dd) */
  first?: string
  /** put each occurrence in this space's Casebook calendar, as the reminder */
  calendar?: boolean
  /** minutes the calendar entry blocks */
  minutes?: number
  steps: RoutineStep[]
  space?: string
  updatedAt?: string
}

export interface StepAnswer {
  text?: string
  /** checklist: items ticked */
  checked?: string[]
  /** review/goals: items dealt with (by id) */
  handled?: string[]
  /** goals: what you'll do this period, per goal */
  notes?: Record<string, string>
  /** scheduling: the events, tasks and notes planned in this step */
  created?: string[]
}

/** One run of a routine for one period; resumable until finished. */
export interface PlanSession {
  batch?: string
  id: string
  routineId: string
  /** first day of the period, YYYY-MM-DD */
  period: string
  startedAt: string
  completedAt?: string
  /** step to resume at */
  step: number
  answers: Record<string, StepAnswer>
  /** tasks and events created during the session */
  created: string[]
  space?: string
  updatedAt?: string
}
