import { BUILTIN_TYPES } from '../seed'
import type { Entity, EntityType, FieldDef, FieldValue, ListEntry, Tag } from '../types'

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
const LEGACY: Record<string, Record<string, string>> = { person: { phone: 'phones', email: 'emails' } }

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
  const legacy = LEGACY[e.typeId]
  if (!legacy) return e
  let fields = e.fields
  for (const [from, to] of Object.entries(legacy)) {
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
