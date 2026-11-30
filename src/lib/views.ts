import { allOccurrences } from './repeat'
import { EVENTS, EVENTS_LOOK } from './eventsType'
import { asTagIds, fieldText, isBlankValue, normPhone } from './fields'
import { eventStatus } from './outcomes'
import { addYears, differenceInCalendarDays, parseISO, setYear, startOfDay } from 'date-fns'
import { linkedIds } from '../store'
import { isNote } from './notes'
import { isCheckin } from './checkins'
import type {
  CalEvent,
  Condition,
  CondOp,
  Entity,
  EntityType,
  FieldType,
  Link,
  SortKey,
  ViewFilter,
  EventKind,
  Tag,
} from '../types'

export const emptyFilter = (types: string[] = []): ViewFilter => ({
  types,
  conditions: [],
  match: 'all',
  linkedTo: [],
})

/* ---------- context: things a filter needs besides the entity itself ---------- */

export interface FilterCtx {
  types: EntityType[]
  links: Link[]
  notesBy: Map<string, string[]>
  /** entity id → start (ms) of its most recent past event */
  lastContact: Map<string, number>
  /** entity id → start (ms) of its next upcoming event */
  nextEvent: Map<string, number>
  now: number
}

export function buildCtx(s: { types: EntityType[]; links: Link[]; entities: Entity[]; events: CalEvent[]; eventKinds?: EventKind[] }): FilterCtx {
  const now = Date.now()
  const notesBy = new Map<string, string[]>()
  // each record's notes: the text of the notes linked to it
  const noteText = new Map(s.entities.filter(isNote).map((n) => [n.id, n.title]))
  for (const l of s.links)
    for (const [n, e] of [[l.a, l.b], [l.b, l.a]]) {
      const t = noteText.get(n)
      if (t !== undefined && !noteText.has(e)) notesBy.set(e, [...(notesBy.get(e) ?? []), t])
    }
  const lastContact = new Map<string, number>()
  const nextEvent = new Map<string, number>()
  for (const ev of allOccurrences(s.events)) {
    // a check-in isn't time together
    if (isCheckin(ev, s.eventKinds)) continue
    const t = new Date(ev.start).getTime()
    // "last contact" only counts what actually happened
    const st = eventStatus(ev, s.eventKinds ?? [], now)
    if (st === 'cancelled' || st === 'missed') continue
    for (const id of ev.entityIds) {
      if (t <= now) {
        if (st !== 'happened') continue
        if (t > (lastContact.get(id) ?? -Infinity)) lastContact.set(id, t)
      } else if (t < (nextEvent.get(id) ?? Infinity)) nextEvent.set(id, t)
    }
  }
  return { types: s.types, links: s.links, notesBy, lastContact, nextEvent, now }
}

/* ---------- fields a filter can test ---------- */

export interface FilterField {
  key: string
  label: string
  type: FieldType | 'lastContact'
  options?: string[]
}

const PSEUDO: FilterField[] = [
  { key: '_title', label: 'Name / title', type: 'text' },
  { key: '_notes', label: 'Notes', type: 'longtext' },
  { key: '_lastContact', label: 'Last event together', type: 'lastContact' },
  // every Tags field the record's type has (types can name theirs differently)
  { key: '_tags', label: 'Tagged', type: 'tags' },
]

/** Fields available for the selected types (all types when none selected), merged by key. */
export function filterFields(types: EntityType[], typeIds: string[]): FilterField[] {
  const pool = typeIds.length ? types.filter((t) => typeIds.includes(t.id)) : types
  const byKey = new Map<string, FilterField & { owners: string[] }>()
  for (const t of pool)
    for (const f of t.fields) {
      if (f.system && !(t.id === 'task' && (f.key === 'done' || f.key === 'due'))) continue
      const cur = byKey.get(f.key)
      if (cur) {
        cur.owners.push(t.name)
        if (f.options) cur.options = [...new Set([...(cur.options ?? []), ...f.options])]
      } else byKey.set(f.key, { key: f.key, label: f.label, type: f.type, options: f.options, owners: [t.name] })
    }
  const fields = [...byKey.values()].map(({ owners, ...f }) => ({
    ...f,
    label: pool.length > 1 && owners.length < pool.length ? `${f.label} (${owners.join(', ')})` : f.label,
  }))
  return [...PSEUDO, ...fields]
}

export const OPS: Record<FilterField['type'], { op: CondOp; label: string; needs?: 'text' | 'number' | 'days' | 'option' | 'date' | 'tag' | 'person' }[]> = (() => {
  const text = [
    { op: 'contains' as const, label: 'contains', needs: 'text' as const },
    { op: 'is' as const, label: 'is exactly', needs: 'text' as const },
    { op: 'notEmpty' as const, label: 'is filled in' },
    { op: 'empty' as const, label: 'is empty' },
  ]
  return {
    text,
    longtext: text,
    url: text,
    phone: text,
    email: text,
    phones: text,
    emails: text,
    list: text,
    tags: [
      { op: 'has', label: 'includes', needs: 'tag' },
      { op: 'lacks', label: 'doesn’t include', needs: 'tag' },
      { op: 'notEmpty', label: 'has any tag' },
      { op: 'empty', label: 'has no tags' },
    ],
    person: [
      { op: 'is', label: 'is', needs: 'person' },
      { op: 'isNot', label: 'is not', needs: 'person' },
      { op: 'notEmpty', label: 'is set' },
      { op: 'empty', label: 'is not set' },
    ],
    select: [
      { op: 'is', label: 'is', needs: 'option' },
      { op: 'isNot', label: 'is not', needs: 'option' },
      { op: 'notEmpty', label: 'is set' },
      { op: 'empty', label: 'is not set' },
    ],
    number: [
      { op: 'eq', label: '=', needs: 'number' },
      { op: 'gt', label: '>', needs: 'number' },
      { op: 'lt', label: '<', needs: 'number' },
      { op: 'notEmpty', label: 'is set' },
      { op: 'empty', label: 'is not set' },
    ],
    date: [
      { op: 'nextDays', label: 'in the next … days', needs: 'days' },
      { op: 'pastDays', label: 'in the past … days', needs: 'days' },
      { op: 'yearlyWithin', label: 'anniversary within … days', needs: 'days' },
      { op: 'before', label: 'before', needs: 'date' },
      { op: 'after', label: 'after', needs: 'date' },
      { op: 'notEmpty', label: 'is set' },
      { op: 'empty', label: 'is not set' },
    ],
    dates: [
      { op: 'nextDays', label: 'in the next … days', needs: 'days' },
      { op: 'pastDays', label: 'in the past … days', needs: 'days' },
      { op: 'yearlyWithin', label: 'anniversary within … days', needs: 'days' },
      { op: 'before', label: 'before', needs: 'date' },
      { op: 'after', label: 'after', needs: 'date' },
      { op: 'notEmpty', label: 'is set' },
      { op: 'empty', label: 'is not set' },
    ],
    checkbox: [
      { op: 'checked', label: 'is checked' },
      { op: 'unchecked', label: 'is not checked' },
    ],
    lastContact: [
      { op: 'olderThan', label: 'more than … days ago (or never)', needs: 'days' },
      { op: 'within', label: 'within the last … days', needs: 'days' },
    ],
  }
})()

/* ---------- matching ---------- */

function fieldValue(e: Entity, field: string, ctx: FilterCtx): unknown {
  if (field === '_title') return e.title
  if (field === '_notes') return (ctx.notesBy.get(e.id) ?? []).join('\n')
  if (field === '_tags') {
    const keys = ctx.types.find((t) => t.id === e.typeId)?.fields.filter((f) => f.type === 'tags').map((f) => f.key) ?? []
    return [...new Set([...(keys.includes('tags') ? [] : ['tags']), ...keys].flatMap((k) => asTagIds(e.fields[k])))]
  }
  return e.fields[field]
}

const blank = isBlankValue

export function testCondition(e: Entity, c: Condition, ctx: FilterCtx): boolean {
  if (c.field === '_lastContact') {
    const n = Number(c.value)
    const last = ctx.lastContact.get(e.id)
    const days = last === undefined ? Infinity : (ctx.now - last) / 86400000
    if (c.op === 'olderThan') return days > n
    if (c.op === 'within') return days <= n
    return true
  }
  const v = fieldValue(e, c.field, ctx)
  if (c.op === 'has') return asTagIds(v).includes(c.value ?? '')
  if (c.op === 'lacks') return !asTagIds(v).includes(c.value ?? '')
  // date conditions on a list of dates: true if any entry matches
  if (Array.isArray(v) && !['empty', 'notEmpty', 'contains', 'is', 'isNot'].includes(c.op))
    return v.some((x) => testValue(x?.value, c, ctx))
  return testValue(v, c, ctx)
}

function testValue(v: unknown, c: Condition, ctx: FilterCtx): boolean {
  const n = Number(c.value)
  const s = blank(v) ? '' : Array.isArray(v) ? fieldText(v) : String(v)
  // list fields (phones, emails…): match any entry; phone numbers also match ignoring formatting
  if (Array.isArray(v) && (c.op === 'contains' || c.op === 'is')) {
    const q = (c.value ?? '').toLowerCase()
    const digits = normPhone(q)
    return v.some((x) => {
      const val = String(x?.value ?? '').toLowerCase()
      if (c.op === 'is') return val === q || (!!digits && normPhone(val) === digits)
      return val.includes(q) || (digits.length >= 3 && normPhone(val).includes(digits))
    })
  }
  switch (c.op) {
    case 'empty':
      return blank(v)
    case 'notEmpty':
      return !blank(v)
    case 'contains':
      return s.toLowerCase().includes((c.value ?? '').toLowerCase())
    case 'is':
      return s.toLowerCase() === (c.value ?? '').toLowerCase()
    case 'isNot':
      return s.toLowerCase() !== (c.value ?? '').toLowerCase()
    case 'eq':
      return !blank(v) && Number(v) === n
    case 'gt':
      return !blank(v) && Number(v) > n
    case 'lt':
      return !blank(v) && Number(v) < n
    case 'checked':
      return !!v
    case 'unchecked':
      return !v
  }
  // date ops
  if (!s) return false
  const d = parseISO(s.length === 10 ? s : s.slice(0, 10))
  if (isNaN(d.getTime())) return false
  const today = startOfDay(ctx.now)
  const diff = differenceInCalendarDays(d, today)
  switch (c.op) {
    case 'before':
      return !!c.value && s.slice(0, 10) < c.value
    case 'after':
      return !!c.value && s.slice(0, 10) > c.value
    case 'nextDays':
      return diff >= 0 && diff <= n
    case 'pastDays':
      return diff <= 0 && diff >= -n
    case 'yearlyWithin': {
      let next = setYear(d, today.getFullYear())
      if (differenceInCalendarDays(next, today) < 0) next = addYears(next, 1)
      return differenceInCalendarDays(next, today) <= n
    }
  }
  return true
}

export function matchesFilter(e: Entity, f: ViewFilter, ctx: FilterCtx): boolean {
  if (e.archived) return false
  if (f.types.length && !f.types.includes(e.typeId)) return false
  if (f.spaces?.length && !f.spaces.includes(e.space ?? 'local')) return false
  if (!f.includeDone && e.typeId === 'task' && e.fields.done) return false
  if (f.linkedTo.length) {
    const mine = new Set(linkedIds(ctx.links, e.id))
    if (!f.linkedTo.some((id) => mine.has(id))) return false
  }
  const conds = f.conditions.filter(isComplete)
  if (!conds.length) return true
  return f.match === 'any' ? conds.some((c) => testCondition(e, c, ctx)) : conds.every((c) => testCondition(e, c, ctx))
}

/** A condition missing its value is ignored instead of hiding everything while you type. */
export function isComplete(c: Condition) {
  const spec = Object.values(OPS)
    .flat()
    .find((o) => o.op === c.op)
  return !spec?.needs || (c.value ?? '') !== ''
}

/* ---------- sorting ---------- */

export const SORTS: { key: SortKey; label: string }[] = [
  { key: 'updated', label: 'Recently updated' },
  { key: 'title', label: 'A → Z' },
  { key: 'lastContact', label: 'Longest since last event' },
  { key: 'nextEvent', label: 'Next event soonest' },
]

export function sortEntities(list: Entity[], sort: SortKey | undefined, ctx: FilterCtx): Entity[] {
  const out = [...list]
  switch (sort) {
    case 'title':
      return out.sort((a, b) => a.title.localeCompare(b.title))
    case 'lastContact':
      return out.sort((a, b) => (ctx.lastContact.get(a.id) ?? -Infinity) - (ctx.lastContact.get(b.id) ?? -Infinity))
    case 'nextEvent':
      return out.sort((a, b) => (ctx.nextEvent.get(a.id) ?? Infinity) - (ctx.nextEvent.get(b.id) ?? Infinity))
    default:
      return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }
}

/* ---------- describing a filter in words ---------- */

export function describeCondition(c: Condition, fields: FilterField[], tags: Tag[] = [], entities: Entity[] = []): string {
  const f = fields.find((x) => x.key === c.field)
  const spec = f && OPS[f.type].find((o) => o.op === c.op)
  if (!f || !spec) return ''
  const label = f.label.replace(/ \(.*\)$/, '')
  if (!spec.needs) return `${label} ${spec.label}`
  if (spec.needs === 'person') return `${label} ${spec.label} ${entities.find((e) => e.id === c.value)?.title ?? '?'}`
  if (spec.needs === 'tag') return `${label} ${spec.label} ${tags.find((t) => t.id === c.value)?.name ?? '?'}`
  if (spec.label.includes('…')) return `${label} ${spec.label.replace('…', c.value ?? '…')}`
  return `${label} ${spec.label} ${c.value ?? ''}`
}

/**
 * What differs between a filter and the one it started from (a saved view, or "everything"), per
 * category, plus a count for the funnel badge: each added/removed/changed condition or linked record
 * counts once; a changed type, space or done-tasks choice counts once each. Sort isn't a filter.
 */
export function filterChanges(f: ViewFilter, base: ViewFilter) {
  const sameSet = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((x) => b.includes(x))
  const key = (c: Condition) => JSON.stringify([c.field, c.op, c.value ?? ''])
  const mine = f.conditions.filter(isComplete).map(key)
  const theirs = base.conditions.filter(isComplete).map(key)
  const conds = mine.filter((k) => !theirs.includes(k)).length + theirs.filter((k) => !mine.includes(k)).length
  const linked = f.linkedTo.filter((x) => !base.linkedTo.includes(x)).length + base.linkedTo.filter((x) => !f.linkedTo.includes(x)).length
  const changed = {
    type: !sameSet(f.types, base.types),
    space: !sameSet(f.spaces, base.spaces),
    where: conds > 0 || (mine.length > 1 && f.match !== base.match),
    linked: linked > 0,
    sort: (f.sort ?? 'updated') !== (base.sort ?? 'updated') || !!f.includeDone !== !!base.includeDone,
  }
  const count =
    Number(changed.type) + Number(changed.space) + conds + (mine.length > 1 && f.match !== base.match ? 1 : 0) + linked + Number(!!f.includeDone !== !!base.includeDone)
  return { changed, count }
}

export function sameFilter(a: ViewFilter, b: ViewFilter) {
  const norm = (f: ViewFilter) =>
    JSON.stringify({
      types: [...f.types].sort(),
      conditions: f.conditions.filter(isComplete).map(({ field, op, value }) => ({ field, op, value })),
      match: f.match,
      linkedTo: [...f.linkedTo].sort(),
      spaces: [...(f.spaces ?? [])].sort(),
      includeDone: !!f.includeDone,
      sort: f.sort ?? 'updated',
    })
  return norm(a) === norm(b)
}


/* ---------- events in the Library ---------- */

/**
 * Events can be searched in the Library too, as a pseudo type in a filter's `types`. "Everything"
 * (no types) leaves them out: there are a lot of them, so you ask for them when looking for one.
 */
export { EVENTS, EVENTS_LOOK }

/** A filter's types in words: "People + Events". */
export const typeWords = (types: EntityType[], ids: string[]) =>
  ids.map((t) => (t === EVENTS ? EVENTS_LOOK.plural : (types.find((x) => x.id === t)?.plural ?? 'Unknown')))

/**
 * The events a filter finds (series once, not each occurrence; no check-ins or deleted
 * occurrences). Conditions test the title, the notes (description, location) and the kind's fields
 * of the same name; a condition on anything else doesn't match an event.
 */
export function matchingEvents(events: CalEvent[], f: ViewFilter, kinds: EventKind[] | undefined, ctx: FilterCtx): CalEvent[] {
  if (!f.types.includes(EVENTS)) return []
  const conds = f.conditions.filter(isComplete)
  return events.filter((ev) => {
    if (ev.skipped || isCheckin(ev, kinds)) return false
    if (f.spaces?.length && !f.spaces.includes(ev.space ?? 'local')) return false
    if (f.linkedTo.length && !f.linkedTo.some((id) => ev.entityIds.includes(id))) return false
    if (!conds.length) return true
    const test = (c: Condition) => {
      if (c.field === '_lastContact') return false
      if (c.field === '_title') return testValue(ev.title, c, ctx)
      if (c.field === '_notes') return testValue([ev.description, ev.location, ev.outcomeNote].filter(Boolean).join('\n'), c, ctx)
      if (!ev.fields || !(c.field in ev.fields)) return c.op === 'empty' || c.op === 'unchecked' || c.op === 'lacks' || c.op === 'isNot'
      const v = ev.fields[c.field]
      if (c.op === 'has') return asTagIds(v).includes(c.value ?? '')
      if (c.op === 'lacks') return !asTagIds(v).includes(c.value ?? '')
      return testValue(v, c, ctx)
    }
    return f.match === 'any' ? conds.some(test) : conds.every(test)
  })
}

/** Events in a view's order: A → Z, the next ones first, or (otherwise) newest first. */
export function sortEvents(list: CalEvent[], sort: SortKey | undefined, now: number): CalEvent[] {
  const out = [...list]
  const t = (e: CalEvent) => new Date(e.start).getTime()
  if (sort === 'title') return out.sort((a, b) => a.title.localeCompare(b.title))
  if (sort === 'nextEvent')
    return out.sort((a, b) => {
      const fa = t(a) >= now, fb = t(b) >= now
      if (fa !== fb) return fa ? -1 : 1
      return fa ? t(a) - t(b) : t(b) - t(a)
    })
  return out.sort((a, b) => t(b) - t(a))
}

/** The collection a tag defines: everything tagged with it, every other filter at its default. */
export const tagFilter = (tagId: string): ViewFilter => ({ ...emptyFilter(), conditions: [{ id: 'tag', field: '_tags', op: 'has', value: tagId }] })
export const tagHref = (tagId: string) => `/library?chip=all&f=${encodeURIComponent(JSON.stringify(tagFilter(tagId)))}`
