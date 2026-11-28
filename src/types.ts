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
  id: string
  name: string
  plural: string
  icon: string
  color: string
  builtin?: boolean
  fields: FieldDef[]
}

export type FieldValue = string | number | boolean | null | undefined

export interface Entity {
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
}

export interface Note {
  id: string
  entityId: string
  text: string
  createdAt: string
  pinned?: boolean
}

export interface CalEvent {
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
}

/** Undirected link between two entities */
export interface Link {
  id: string
  a: string
  b: string
}

export interface GoalLog {
  id: string
  goalId: string
  /** yyyy-MM-dd */
  date: string
  value: number
  note?: string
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
}

export interface SavedView {
  id: string
  name: string
  icon: string
  color: string
  filter: ViewFilter
}
