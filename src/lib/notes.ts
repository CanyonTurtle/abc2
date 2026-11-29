import type { DayNote, Entity, Link, Note, Tag, Tombstones } from '../types'

/**
 * Notes are records of the built-in Note type: the text is the record's title (it can run over
 * several lines), `fields.at` is when it's about (it puts the note on the planner and on timelines),
 * `fields.pinned` keeps it at the top of a case file. Like tasks, they're linked to whatever they're
 * about through links, and carry tags.
 *
 * Before, a note belonged to one record (`Note`) and each day had a "plan for the day" text
 * (`DayNote`). `migrateNotes` turns both into Note records; it runs on load, on sync and on backup
 * restore, so records from a device that hasn't updated yet are turned into notes too.
 */
export const NOTE = 'note'

export const isNote = (e: Pick<Entity, 'typeId'>) => e.typeId === NOTE

/** When a note is about (falls back to when it was written). */
export function noteAt(e: Entity): Date {
  const at = e.fields.at
  return new Date(typeof at === 'string' && at ? at : e.createdAt)
}

/** The first line, for one-line lists. */
export function noteLine(e: Pick<Entity, 'title'>): string {
  return e.title.split('\n').find((l) => l.trim())?.trim() ?? ''
}

/** Notes linked to a record: pinned first, then the newest. */
export function notesOf(entities: Entity[], links: Link[], id: string): Entity[] {
  const ids = new Set<string>()
  for (const l of links) {
    if (l.a === id) ids.add(l.b)
    else if (l.b === id) ids.add(l.a)
  }
  return entities.filter((e) => isNote(e) && ids.has(e.id)).sort(byPinnedThenNewest)
}

export const byPinnedThenNewest = (a: Entity, b: Entity) =>
  Number(!!b.fields.pinned) - Number(!!a.fields.pinned) || noteAt(b).getTime() - noteAt(a).getTime()

/** The tag old "plan for the day" notes get (a fixed id, so every device makes the same one). */
export const PLAN_TAG: Tag = { id: 'tag-plan', name: 'Plan', icon: '🗓️', color: '#2f7dd1' }

/** Fixed ids, so two devices migrating the same old note make the same records. */
const linkId = (noteId: string, entityId: string) => `${noteId}~${entityId}`
export const dayNoteId = (date: string) => `daynote-${date}`

const newer = (a?: string, b?: string) => (a ?? '') > (b ?? '')

interface NoteData {
  entities: Entity[]
  links: Link[]
  notes: Note[]
  dayNotes: Record<string, DayNote>
  tags: Tag[]
  deleted: Tombstones
}

/**
 * Turn old notes and day notes into Note records. Returns a patch, or {} when there's nothing to
 * do. Old records leave tombstones (unless `tombstones` is off, for data that never synced) so
 * other devices drop them instead of sending them back. An old note edited on a device that hasn't
 * updated yet arrives newer than its Note record, and updates it.
 */
export function migrateNotes(s: NoteData, opts: { tombstones?: boolean; planTag?: boolean } = {}): Partial<NoteData> {
  if (!s.notes?.length && !Object.keys(s.dayNotes ?? {}).length) return {}
  const days = Object.entries(s.dayNotes ?? {}).filter(([, n]) => n.text?.trim())
  const tombstones = opts.tombstones ?? true
  const at = new Date().toISOString()
  const deleted: Tombstones = { ...s.deleted }
  const byId = new Map(s.entities.map((e) => [e.id, e]))
  const added: Entity[] = []
  const links = [...s.links]
  const linkIds = new Set(links.map((l) => l.id))
  const put = (e: Entity) => {
    const cur = byId.get(e.id)
    if (cur && !newer(e.updatedAt, cur.updatedAt)) return false
    // an edit from an old device changes the text, time and pin; tags and links stay as they are
    const next = cur ? { ...cur, title: e.title, fields: { ...cur.fields, at: e.fields.at, pinned: e.fields.pinned }, updatedAt: e.updatedAt } : e
    byId.set(e.id, next)
    if (!cur) added.push(next)
    return true
  }

  for (const n of s.notes ?? []) {
    const updatedAt = n.updatedAt ?? n.createdAt
    put({
      id: n.id,
      typeId: NOTE,
      title: n.text,
      fields: { at: n.createdAt, pinned: !!n.pinned },
      tags: [],
      createdAt: n.createdAt,
      updatedAt,
      ...(n.space ? { space: n.space } : {}),
      ...(n.batch ? { batch: n.batch } : {}),
    })
    const lid = linkId(n.id, n.entityId)
    // kept even when that record hasn't arrived yet (from another space, or later in the sync)
    if (n.entityId && !linkIds.has(lid)) {
      linkIds.add(lid)
      links.push({ id: lid, a: n.id, b: n.entityId, updatedAt, ...(n.space ? { space: n.space } : {}), ...(n.batch ? { batch: n.batch } : {}) })
    }
    if (tombstones) deleted['notes:' + n.id] = { at, space: n.space ?? 'local' }
  }

  let planUsed = false
  for (const [date, n] of days) {
    const id = dayNoteId(date)
    const updatedAt = n.updatedAt ?? at
    const wantTag = opts.planTag ?? true
    if (put({
      id,
      typeId: NOTE,
      title: n.text.trim(),
      // the morning of that day, where a plan goes
      fields: { at: new Date(`${date}T08:00:00`).toISOString(), pinned: false, ...(wantTag ? { tags: [PLAN_TAG.id] } : {}) },
      tags: [],
      createdAt: updatedAt,
      updatedAt,
      ...(n.space ? { space: n.space } : {}),
      ...(n.batch ? { batch: n.batch } : {}),
    }) && wantTag) planUsed = true
  }
  if (tombstones) for (const [date, n] of Object.entries(s.dayNotes ?? {})) deleted['dayNotes:' + date] = { at, space: n.space ?? 'local' }

  const tags = planUsed && !s.tags.some((t) => t.id === PLAN_TAG.id) ? [...s.tags, PLAN_TAG] : s.tags
  return {
    entities: [...s.entities.map((e) => byId.get(e.id)!), ...added],
    links,
    notes: [],
    dayNotes: {},
    ...(tags !== s.tags ? { tags } : {}),
    ...(tombstones ? { deleted } : {}),
  }
}
