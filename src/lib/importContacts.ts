import { uid, type Data } from '../store'
import type { Entity, EntitySource, FieldValue, ImportBatch, Link, ListEntry } from '../types'
import { NOTE, notesOf } from './notes'
import { asList, normEmail, normPhone } from './fields'
import type { Contact } from './vcard'

/** Person fields a contact import owns (and updates on re-import). */
const OWNED = ['phones', 'emails', 'birthday', 'address', 'company'] as const

export type MatchBy = 'source' | 'phone' | 'email' | 'name'
export type RowAction = 'add' | 'update' | 'skip'
export interface ImportRow {
  key: string
  contact: Contact
  sourceId: string
  match?: { entity: Entity; by: MatchBy }
  action: RowAction
}

/** A contact's identity: its UID, or (cards without one) a fingerprint of name + first phone/email. */
export function sourceIdOf(c: Contact): string {
  return c.uid || `fp:${c.name.toLowerCase()}|${normPhone(c.phones[0]?.value ?? '')}|${normEmail(c.emails[0]?.value ?? '')}`
}

const phoneKeys = (l: ListEntry[]) => l.map((x) => normPhone(x.value)).filter((p) => p.length >= 7)
const emailKeys = (l: ListEntry[]) => l.map((x) => normEmail(x.value)).filter(Boolean)

/**
 * Match each contact to a person you already have: the same contact imported before, then the same
 * phone number or email, then the same name. Name-only matches are never merged unless you say so.
 */
export function planImport(contacts: Contact[], s: Pick<Data, 'entities'>): ImportRow[] {
  const people = s.entities.filter((e) => e.typeId === 'person')
  const bySource = new Map<string, Entity>()
  const byPhone = new Map<string, Entity>()
  const byEmail = new Map<string, Entity>()
  const byName = new Map<string, Entity>()
  for (const e of people) {
    for (const src of e.sources ?? []) bySource.set(src.id, e)
    for (const p of phoneKeys(asList(e.fields.phones))) if (!byPhone.has(p)) byPhone.set(p, e)
    for (const m of emailKeys(asList(e.fields.emails))) if (!byEmail.has(m)) byEmail.set(m, e)
    const n = e.title.trim().toLowerCase()
    if (n && !byName.has(n)) byName.set(n, e)
  }
  return contacts.map((contact, i) => {
    const sourceId = sourceIdOf(contact)
    let match: ImportRow['match']
    const src = bySource.get(sourceId)
    if (src) match = { entity: src, by: 'source' }
    else {
      const p = phoneKeys(contact.phones).map((k) => byPhone.get(k)).find(Boolean)
      const m = emailKeys(contact.emails).map((k) => byEmail.get(k)).find(Boolean)
      const n = byName.get(contact.name.trim().toLowerCase())
      if (p) match = { entity: p, by: 'phone' }
      else if (m) match = { entity: m, by: 'email' }
      else if (n) match = { entity: n, by: 'name' }
    }
    const action: RowAction = !match ? 'add' : match.by === 'name' ? 'skip' : 'update'
    return { key: `${i}:${sourceId}`, contact, sourceId, match, action }
  })
}

const ownedValues = (c: Contact): Record<string, FieldValue> => ({
  title: c.name,
  phones: c.phones,
  emails: c.emails,
  birthday: c.birthday ?? null,
  address: c.address ?? null,
  company: c.company ?? null,
})
const blank = (v: FieldValue) => (Array.isArray(v) ? !asList(v).some((x) => x.value.trim()) : v === null || v === undefined || v === '')
const same = (a: FieldValue, b: FieldValue) => (blank(a) && blank(b)) || JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** Add entries the record doesn't have yet (by normalized value), keeping its order and labels. */
function unionList(cur: ListEntry[], next: ListEntry[], key: 'phones' | 'emails'): ListEntry[] {
  const norm = key === 'phones' ? normPhone : normEmail
  const have = new Set(cur.map((x) => norm(x.value)))
  return [...cur, ...next.filter((x) => !have.has(norm(x.value)))]
}

/**
 * Turn the chosen rows into new and updated records.
 * - New people go in `spaceId`, tagged with the batch so the import can be undone.
 * - Updating a person imported from this contact before: each contact field follows the contact,
 *   unless you changed it in Casebook since (then yours is kept).
 * - Updating a person matched by phone/email/name: only fills what's missing and adds new numbers
 *   and emails; nothing you wrote is overwritten.
 */
export function buildImport(rows: ImportRow[], s: Pick<Data, 'entities' | 'links'>, spaceId: string, name: string) {
  const now = new Date().toISOString()
  const batch: ImportBatch = { id: 'import-' + uid(), name, at: now, added: 0, updated: 0 }
  const add: Entity[] = []
  const update: Entity[] = []
  // a contact's note becomes a Note record linked to the person
  const notes: Entity[] = []
  const links: Link[] = []
  const addNote = (personId: string, text: string, space: string | undefined) => {
    const id = uid()
    notes.push({ id, typeId: NOTE, title: text, fields: { at: now, pinned: false }, tags: [], createdAt: now, updatedAt: now, ...(space ? { space } : {}), batch: batch.id })
    links.push({ id: uid(), a: id, b: personId, ...(space ? { space } : {}), batch: batch.id })
  }
  const updated = new Map<string, Entity>()

  for (const r of rows) {
    if (r.action === 'skip') continue
    const vals = ownedValues(r.contact)
    const source: EntitySource = { kind: 'vcard', id: r.sourceId, importedAt: now, snap: vals }
    if (r.action === 'add' || !r.match) {
      const id = uid()
      const fields: Entity['fields'] = {}
      for (const k of OWNED) if (!blank(vals[k])) fields[k] = vals[k]
      add.push({ id, typeId: 'person', title: r.contact.name, fields, tags: [], createdAt: now, updatedAt: now, space: spaceId, batch: batch.id, sources: [source] })
      if (r.contact.note) addNote(id, r.contact.note, spaceId)
      continue
    }
    const base = updated.get(r.match.entity.id) ?? s.entities.find((e) => e.id === r.match!.entity.id) ?? r.match.entity
    const prev = (base.sources ?? []).find((x) => x.id === r.sourceId)
    const fields = { ...base.fields }
    let title = base.title
    for (const k of ['title', ...OWNED]) {
      const cur = k === 'title' ? title : fields[k]
      const next = vals[k]
      let out: FieldValue
      if (prev) out = same(cur, prev.snap[k]) ? next : cur // follow the contact unless edited here
      else if (k === 'phones' || k === 'emails') out = unionList(asList(cur), asList(next), k)
      else out = blank(cur) ? next : cur
      if (k === 'title') title = String(out || title)
      else if (blank(out)) delete fields[k]
      else fields[k] = out
    }
    const sources = [...(base.sources ?? []).filter((x) => x.id !== r.sourceId), source]
    const e: Entity = { ...base, title, fields, sources }
    updated.set(e.id, e)
    if (r.contact.note && !notesOf(s.entities, s.links, e.id).some((n) => n.title.trim() === r.contact.note!.trim()))
      addNote(e.id, r.contact.note, e.space)
  }
  update.push(...updated.values())
  batch.added = add.length
  batch.updated = update.length
  return { batch, add, update, notes, links }
}
