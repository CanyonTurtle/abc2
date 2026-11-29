import { BUILTIN_TYPES } from '../seed'
import type { Condition, Entity, EntityType, FieldDef, FieldValue, ListEntry, SavedView, Tag } from '../types'

/** Field types that hold an ordered, labeled list. */
export const LIST_TYPES = new Set(['phones', 'emails', 'list', 'dates'])
export const isListType = (t: string) => LIST_TYPES.has(t)

export const asList = (v: unknown): ListEntry[] =>
  Array.isArray(v) ? (v as unknown[]).filter((x): x is ListEntry => !!x && typeof (x as ListEntry).value === 'string') : []

/** A Tags field's value: the ids of its tags. */
export const asTagIds = (v: unknown): string[] => (Array.isArray(v) ? (v as unknown[]).filter((x): x is string => typeof x === 'string') : [])

/** The tags a value names, in your tag order (ids of deleted tags are skipped). */
export const tagsOf = (v: unknown, tags: Tag[]): Tag[] => {
  const ids = new Set(asTagIds(v))
  return tags.filter((t) => ids.has(t.id))
}
export const tagLabel = (t: Tag) => (t.icon ? `${t.icon} ${t.name}` : t.name)

/** A field value as plain text, for search, filters and one-line summaries. Tag names need `tags`. */
export function fieldText(v: FieldValue, tags: Tag[] = []): string {
  if (v === null || v === undefined || v === false) return ''
  if (Array.isArray(v)) {
    const ids = asTagIds(v)
    if (ids.length) return tagsOf(ids, tags).map(tagLabel).join(', ')
    return asList(v).map((x) => x.value).join(', ')
  }
  return String(v)
}
export const isBlankValue = (v: unknown) =>
  Array.isArray(v) ? !asTagIds(v).length && asList(v).every((x) => !x.value.trim()) : v === null || v === undefined || v === '' || v === false

/** Ignore formatting and a leading country code 1, so "+1 (555) 014-2" matches "5550142". */
export function normPhone(p: string): string {
  const d = p.replace(/[^\d]/g, '')
  return d.length === 11 && d.startsWith('1') ? d.slice(1) : d
}
export const normEmail = (e: string) => e.trim().toLowerCase()

/** Year Apple and others use for "birthday without a year". */
export const NO_YEAR = '1604'

/** Fields from older versions that a core field replaced. */
const LEGACY: Record<string, Record<string, string>> = {
  person: { phone: 'phones', email: 'emails', relationship: 'tags' },
  goal: { category: 'tags' },
}

/**
 * Enforce the built-in definitions on a (possibly synced, possibly older) copy of a type: core and
 * system fields come from the app; the stored copy only contributes order, hidden flags and the
 * fields you added yourself.
 */
export function normalizeType(t: EntityType): EntityType {
  const code = BUILTIN_TYPES.find((b) => b.id === t.id)
  if (!code) return t
  const legacy = LEGACY[t.id] ?? {}
  const locked = new Map(code.fields.filter((f) => f.core || f.system).map((f) => [f.key, f]))
  const out: FieldDef[] = []
  const seen = new Set<string>()
  const add = (f: FieldDef) => {
    if (seen.has(f.key)) return
    seen.add(f.key)
    out.push(f)
  }
  for (const f of t.fields ?? []) {
    const key = legacy[f.key] ?? f.key
    const def = locked.get(key)
    if (def) add({ ...def, ...(def.core && f.hidden ? { hidden: true } : {}) })
    else if (!legacy[f.key]) add({ ...f, core: undefined, system: undefined, hint: undefined })
  }
  const missing = code.fields.filter((f) => (f.core || f.system) && !seen.has(f.key))
  let fields = [...out, ...missing.filter((f) => f.system)]
  // a copy from before some core fields existed: use the app's order for core fields, then yours
  if (missing.some((f) => f.core)) {
    const hidden = new Set(out.filter((f) => f.hidden).map((f) => f.key))
    const core = code.fields.filter((f) => f.core).map((f) => (hidden.has(f.key) ? { ...f, hidden: true } : f))
    fields = [...core, ...out.filter((f) => !f.core && !f.system), ...code.fields.filter((f) => f.system)]
  }
  return { ...t, name: code.name, plural: code.plural, builtin: true, fields }
}

export function normalizeTypes(types: EntityType[]): EntityType[] {
  const out = types.map(normalizeType)
  for (const b of BUILTIN_TYPES) if (!out.some((t) => t.id === b.id)) out.push(b)
  return out
}

/** Bring a record's field values up to date with the current data model (e.g. phone → phones list). */
export function normalizeEntity(e: Entity): Entity {
  // tasks from before every task had a due date: due the day they were made (or done). The same on
  // every device, so the records stay as they are; an overdue one shows on today's planner.
  if (e.typeId === 'task' && !e.fields.due) {
    const from = String(e.fields.start || e.fields.completedAt || e.createdAt)
    const d = new Date(from)
    const due = isNaN(d.getTime()) ? from.slice(0, 10) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    e = { ...e, fields: { ...e.fields, due } }
  }
  const legacy = LEGACY[e.typeId]
  if (!legacy) return e
  let fields = e.fields
  for (const [from, to] of Object.entries(legacy)) {
    if (to === 'tags') continue // migrateChoicesToTags, which also creates the tags
    const v = fields[from]
    if (v === undefined) continue
    fields = { ...fields }
    if (typeof v === 'string' && v.trim() && !asList(fields[to]).length)
      fields[to] = [{ label: to === 'phones' ? 'mobile' : 'personal', value: v.trim() }]
    delete fields[from]
  }
  return fields === e.fields ? e : { ...e, fields }
}

/** Tappable link for a list entry, by field type. */
export function entryHref(type: string, value: string): string | null {
  const v = value.trim()
  if (type === 'phones') return `tel:${v.replace(/[^\d+*#,;]/g, '')}`
  if (type === 'emails') return `mailto:${v}`
  if (/^https?:\/\//i.test(v)) return v
  return null
}

/* ---------- choice fields that became tags ---------- */

/** Built-in choice fields replaced by tags: type → the old field's key. */
const CHOICES_TO_TAGS: Record<string, string> = { person: 'relationship', goal: 'category' }
const TAG_LOOK: Record<string, { icon?: string; color: string }> = {
  friend: { icon: '🫶', color: '#d18a2f' },
  family: { icon: '👪', color: '#d14545' },
  colleague: { icon: '💼', color: '#2f7dd1' },
  client: { icon: '🤝', color: '#4f8a5b' },
  neighbor: { icon: '🏡', color: '#7a5bd1' },
  health: { icon: '💧', color: '#2f9bd1' },
  fitness: { icon: '🏃', color: '#4f8a5b' },
  relationships: { icon: '💞', color: '#d14577' },
  spiritual: { icon: '🙏', color: '#7a5bd1' },
  learning: { icon: '📚', color: '#b3407d' },
  career: { icon: '💼', color: '#2f7dd1' },
  finance: { icon: '💰', color: '#c9a227' },
}
const slugName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tag'
/** The same tag on every device for the same name, so devices migrating separately agree. */
export const tagIdFor = (name: string) => 'tag-' + slugName(name)

/**
 * Relationship (people) and Category (goals) used to be choice fields; they're tags now. Moves their
 * values into the Tags field (creating the tags) and rewrites saved-view conditions on them.
 * Returns only what changed.
 */
export function migrateChoicesToTags(d: { entities: Entity[]; tags: Tag[]; views: SavedView[] }): Partial<{ entities: Entity[]; tags: Tag[]; views: SavedView[] }> {
  const tags = new Map(d.tags.map((t) => [t.id, t]))
  let tagsChanged = false
  const ensure = (name: string) => {
    const id = tagIdFor(name)
    if (!tags.has(id)) {
      const look = TAG_LOOK[slugName(name)] ?? { color: '#6c716d' }
      tags.set(id, { id, name: name.trim(), color: look.color, ...(look.icon ? { icon: look.icon } : {}) })
      tagsChanged = true
    }
    return id
  }
  let entitiesChanged = false
  const entities = d.entities.map((e) => {
    const key = CHOICES_TO_TAGS[e.typeId]
    if (!key || !(key in e.fields)) return e
    const v = e.fields[key]
    const fields = { ...e.fields }
    delete fields[key]
    if (typeof v === 'string' && v.trim() && v !== 'Other') fields.tags = [...new Set([...asTagIds(fields.tags), ensure(v)])]
    entitiesChanged = true
    return { ...e, fields }
  })
  const oldKeys = new Set(Object.values(CHOICES_TO_TAGS))
  let viewsChanged = false
  const views = d.views.map((v) => {
    if (!v.filter.conditions.some((c) => oldKeys.has(c.field))) return v
    viewsChanged = true
    const conditions = v.filter.conditions.map((c): Condition => {
      if (!oldKeys.has(c.field)) return c
      if (c.op === 'is' && c.value) return { ...c, field: 'tags', op: 'has', value: ensure(c.value) }
      if (c.op === 'isNot' && c.value) return { ...c, field: 'tags', op: 'lacks', value: ensure(c.value) }
      return { ...c, field: 'tags', op: c.op === 'notEmpty' ? 'notEmpty' : 'empty', value: '' }
    })
    return { ...v, filter: { ...v.filter, conditions } }
  })
  return {
    ...(entitiesChanged ? { entities } : {}),
    ...(tagsChanged ? { tags: [...tags.values()] } : {}),
    ...(viewsChanged ? { views } : {}),
  }
}
