import { SPACELESS, SYNCED, spaceOf, type Data, type SyncedCollection } from '../store'
import type { DayNote, Space, Tombstones } from '../types'

/**
 * The file kept in each Google account's hidden Drive app folder: every record in that space,
 * plus the shared definitions (types, views), plus tombstones for deletions.
 *
 * Merging is per record, last-writer-wins on `updatedAt`; a tombstone beats any version of the
 * record older than it. That makes sync order-independent: devices can pull and push in any order
 * and converge.
 */
export interface SpaceFile {
  format: 1
  space: Pick<Space, 'id' | 'name' | 'icon' | 'color' | 'shared' | 'metaUpdatedAt'> & { calendarId?: string | null }
  savedAt: string
  records: { [K in SyncedCollection]: Data[K] } & { dayNotes: (DayNote & { id: string })[] }
  deleted: Record<string, string>
}

type Rec = { id: string; updatedAt?: string; space?: string }

const inSpace = (col: SyncedCollection, r: Rec, spaceId: string) => SPACELESS.has(col) || spaceOf(r) === spaceId

/** What this device would write for a space. */
export function buildSpaceFile(s: Data, space: Space): SpaceFile {
  const records = {} as SpaceFile['records']
  for (const col of SYNCED) (records as Record<string, Rec[]>)[col] = (s[col] as Rec[]).filter((r) => inSpace(col, r, space.id))
  records.dayNotes = Object.entries(s.dayNotes)
    .filter(([, n]) => spaceOf(n) === space.id)
    .map(([id, n]) => ({ id, ...n }))
  const deleted: Record<string, string> = {}
  for (const [key, t] of Object.entries(s.deleted)) if (t.space === space.id || t.space === '*') deleted[key] = t.at
  return {
    format: 1,
    space: {
      id: space.id,
      name: space.name,
      icon: space.icon,
      color: space.color,
      shared: space.shared,
      metaUpdatedAt: space.metaUpdatedAt,
      calendarId: space.calendarId ?? null,
    },
    savedAt: new Date().toISOString(),
    records,
    deleted,
  }
}

const newer = (a?: string, b?: string) => (a ?? '') > (b ?? '')

/**
 * Merge a remote space file into local data. Returns the patch to apply (without stamping) and
 * whether anything changed locally.
 */
export function mergeSpaceFile(s: Data, file: SpaceFile, spaceId: string): { patch: Partial<Data>; changed: boolean } {
  const patch: Partial<Data> = {}
  let changed = false
  const deleted: Tombstones = { ...s.deleted }

  // remote tombstones we haven't seen (or newer than ours)
  for (const [key, at] of Object.entries(file.deleted ?? {})) {
    const space = key.startsWith('types:') || key.startsWith('views:') || key.startsWith('eventKinds:') ? '*' : spaceId
    if (newer(at, deleted[key]?.at)) deleted[key] = { at, space }
  }

  for (const col of SYNCED) {
    const local = s[col] as Rec[]
    const byId = new Map(local.map((r) => [r.id, r]))
    let colChanged = false
    for (const raw of (file.records?.[col] ?? []) as Rec[]) {
      const r: Rec = SPACELESS.has(col) ? raw : { ...raw, space: spaceId }
      const mine = byId.get(r.id)
      const tomb = deleted[`${col}:${r.id}`]
      if (tomb && !newer(r.updatedAt, tomb.at)) continue // deleted after this version
      if (!mine || newer(r.updatedAt, mine.updatedAt)) {
        byId.set(r.id, r)
        colChanged = true
      }
    }
    // apply tombstones to local copies that belong to this space (or shared definitions)
    for (const [id, r] of byId) {
      const tomb = deleted[`${col}:${id}`]
      if (!tomb || !inSpace(col, r, spaceId)) continue
      if ((tomb.space === spaceId || tomb.space === '*') && !newer(r.updatedAt, tomb.at)) {
        byId.delete(id)
        colChanged = true
      }
    }
    if (colChanged) {
      ;(patch as Record<string, Rec[]>)[col] = [...byId.values()]
      changed = true
    }
  }

  // day notes
  const days = { ...s.dayNotes }
  let daysChanged = false
  for (const n of file.records?.dayNotes ?? []) {
    const tomb = deleted['dayNotes:' + n.id]
    if (tomb && !newer(n.updatedAt, tomb.at)) continue
    if (!days[n.id] || newer(n.updatedAt, days[n.id].updatedAt)) {
      days[n.id] = { text: n.text, updatedAt: n.updatedAt, space: spaceId }
      daysChanged = true
    }
  }
  if (daysChanged) {
    patch.dayNotes = days
    changed = true
  }

  if (JSON.stringify(deleted) !== JSON.stringify(s.deleted)) patch.deleted = deleted
  return { patch, changed }
}

/** Stable fingerprint of a file's content (ignoring when it was saved), to skip no-op uploads. */
export function fileFingerprint(f: SpaceFile): string {
  return JSON.stringify({ space: f.space, records: f.records, deleted: f.deleted })
}
