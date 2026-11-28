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

export interface FieldDef {
  key: string
  label: string
  type: FieldType
  options?: string[]
  /** hidden from generic field editors (managed by specialised UI) */
  system?: boolean
}

export interface EntityType {
  /** part of the demo data (Settings → Data can remove it all) */
  demo?: boolean
  id: string
  name: string
  plural: string
  icon: string
  color: string
  builtin?: boolean
  fields: FieldDef[]
  updatedAt?: string
}

export type FieldValue = string | number | boolean | null | undefined

export interface Entity {
  /** part of the demo data (Settings → Data can remove it all) */
  demo?: boolean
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
}

export interface Note {
  /** part of the demo data (Settings → Data can remove it all) */
  demo?: boolean
  id: string
  entityId: string
  text: string
  createdAt: string
  pinned?: boolean
  updatedAt?: string
  space?: string
}

export interface CalEvent {
  /** part of the demo data (Settings → Data can remove it all) */
  demo?: boolean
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
}

/** Undirected link between two entities */
export interface Link {
  /** part of the demo data (Settings → Data can remove it all) */
  demo?: boolean
  id: string
  a: string
  b: string
  updatedAt?: string
  space?: string
}

export interface GoalLog {
  /** part of the demo data (Settings → Data can remove it all) */
  demo?: boolean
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
export type GoalSource = 'manual' | 'events' | 'tasks'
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
  /** part of the demo data (Settings → Data can remove it all) */
  demo?: boolean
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
  /** part of the demo data (Settings → Data can remove it all) */
  demo?: boolean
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
