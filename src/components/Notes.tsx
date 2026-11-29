import { format, formatDistanceToNow, isSameYear, isToday } from 'date-fns'
import { useState } from 'react'
import { linkedIds, spaceOf, useStore } from '../store'
import type { Entity } from '../types'
import { isNote, noteAt } from '../lib/notes'
import { SpaceBadge, SpacePicker } from './Spaces'
import { TagInput, TagList } from './Tags'
import { Empty, EntityChip, EntityPicker, Modal } from './ui'

/** "2:15 PM" today, "Mon, Nov 3 · 2:15 PM" this year, with the year further back. */
export function noteTime(at: Date): string {
  if (isToday(at)) return format(at, 'h:mm a')
  return format(at, isSameYear(at, new Date()) ? 'EEE, MMM d · h:mm a' : 'MMM d, yyyy · h:mm a')
}

/** `<input type="datetime-local">` value for a date, and back. */
const toLocal = (d: Date) => format(d, "yyyy-MM-dd'T'HH:mm")
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null)

/** Write a new note: linked to `links`, at `at` (default: when it's saved). */
export function NoteComposer({
  links = [],
  at,
  space: space0,
  placeholder = 'Add a note…',
  rows = 2,
  onAdded,
  autoFocus,
}: {
  links?: string[]
  at?: () => string
  space?: string
  placeholder?: string
  rows?: number
  onAdded?: () => void
  autoFocus?: boolean
}) {
  const addNote = useStore((s) => s.addNote)
  const defaultSpace = useStore((s) => s.defaultSpace)
  const [text, setText] = useState('')
  const [space, setSpace] = useState(space0 ?? defaultSpace)
  return (
    <form
      className="note-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (!text.trim()) return
        addNote(text.trim(), { links, at: at?.(), space })
        setText('')
        onAdded?.()
      }}
    >
      <textarea
        rows={rows}
        autoFocus={autoFocus}
        placeholder={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit()
        }}
      />
      <div className="row note-form-actions">
        <SpacePicker value={space} onChange={setSpace} label="Save note in" />
        <button className="btn primary small" disabled={!text.trim()}>
          Add note
        </button>
      </div>
    </form>
  )
}

export function NoteList({ notes, context, empty = 'No notes yet.' }: { notes: Entity[]; context?: string; empty?: string }) {
  if (!notes.length) return <Empty>{empty}</Empty>
  return (
    <ul className="notes">
      {notes.map((n) => (
        <NoteItem key={n.id} note={n} context={context} />
      ))}
    </ul>
  )
}

/** One note: its text, when, what it's about; Pin, Edit and Delete. `context`: the record whose page it's on. */
export function NoteItem({ note, context }: { note: Entity; context?: string }) {
  const [editing, setEditing] = useState(false)
  if (editing) return <li className="editing"><NoteEdit note={note} onDone={() => setEditing(false)} /></li>
  return (
    <li className={note.fields.pinned ? 'pinned' : ''}>
      <NoteView note={note} context={context} onEdit={() => setEditing(true)} />
    </li>
  )
}

function NoteView({ note, context, onEdit }: { note: Entity; context?: string; onEdit: () => void }) {
  const setField = useStore((s) => s.setField)
  const deleteEntity = useStore((s) => s.deleteEntity)
  const links = useStore((s) => s.links)
  const entities = useStore((s) => s.entities)
  const about = linkedIds(links, note.id)
    .filter((id) => id !== context)
    .map((id) => entities.find((e) => e.id === id))
    .filter((e): e is Entity => !!e && !isNote(e))
  const at = noteAt(note)
  return (
    <>
      <div className="pre note-text" onDoubleClick={onEdit}>
        {note.title}
      </div>
      {(about.length > 0 || note.fields.tags) && (
        <div className="chips note-about">
          {about.map((e) => (
            <EntityChip key={e.id} entity={e} />
          ))}
          <TagList value={note.fields.tags} small />
        </div>
      )}
      <div className="note-meta">
        <SpaceBadge record={note} />
        <span className="muted small" title={format(at, 'PPpp')}>
          {Math.abs(Date.now() - at.getTime()) < 7 * 86400000 && !isToday(at) ? formatDistanceToNow(at, { addSuffix: true }) : noteTime(at)}
        </span>
        <button className="link-btn small" onClick={() => setField(note.id, 'pinned', !note.fields.pinned)}>
          {note.fields.pinned ? '📌 Unpin' : 'Pin'}
        </button>
        <button className="link-btn small" onClick={onEdit}>
          Edit
        </button>
        <button className="link-btn small danger" onClick={() => confirm('Delete this note?') && deleteEntity(note.id)}>
          Delete
        </button>
      </div>
    </>
  )
}

/** Edit a note in place: text, when, tags, what it's linked to, and its space. */
export function NoteEdit({ note, onDone }: { note: Entity; onDone: () => void }) {
  const updateEntity = useStore((s) => s.updateEntity)
  const link = useStore((s) => s.link)
  const unlink = useStore((s) => s.unlink)
  const links = useStore((s) => s.links)
  const entities = useStore((s) => s.entities)
  const [text, setText] = useState(note.title)
  const [when, setWhen] = useState(toLocal(noteAt(note)))
  const [tags, setTags] = useState<string[]>(Array.isArray(note.fields.tags) ? (note.fields.tags as string[]) : [])
  const [space, setSpace] = useState(spaceOf(note))
  const ids = linkedIds(links, note.id)
  const about = ids.map((id) => entities.find((e) => e.id === id)).filter((e): e is Entity => !!e)
  const save = () => {
    if (!text.trim()) return
    updateEntity(note.id, {
      title: text.trim(),
      fields: { ...note.fields, at: fromLocal(when) ?? note.fields.at, tags },
      ...(space !== spaceOf(note) ? { space } : {}),
    })
    onDone()
  }
  return (
    <form
      className="note-edit"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <textarea
        rows={Math.min(10, Math.max(3, text.split('\n').length + 1))}
        value={text}
        autoFocus
        aria-label="Note"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit()
          if (e.key === 'Escape') onDone()
        }}
      />
      <label className="note-when">
        When
        <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
      </label>
      <TagInput value={tags} onChange={setTags} />
      <div className="label">About</div>
      <div className="chips">
        {about.map((e) => (
          <EntityChip key={e.id} entity={e} noLink onRemove={() => unlink(note.id, e.id)} />
        ))}
      </div>
      <EntityPicker exclude={[note.id, ...ids]} onPick={(id) => link(note.id, id)} />
      <div className="row note-form-actions">
        <SpacePicker value={space} onChange={setSpace} label="Note in" />
        <span className="spacer" />
        <button type="button" className="btn ghost small" onClick={onDone}>
          Cancel
        </button>
        <button className="btn primary small" disabled={!text.trim()}>
          Save
        </button>
      </div>
    </form>
  )
}

/** A note opened from a time view (the planner's timeline, a case file's timeline). */
export function NoteModal({ id, onClose }: { id: string; onClose: () => void }) {
  const note = useStore((s) => s.entities.find((e) => e.id === id))
  const [editing, setEditing] = useState(false)
  if (!note) return null
  return (
    <Modal title="📝 Note" onClose={onClose}>
      <ul className="notes">
        <li className={note.fields.pinned ? 'pinned' : editing ? 'editing' : ''}>
          {editing ? <NoteEdit note={note} onDone={() => setEditing(false)} /> : <NoteView note={note} onEdit={() => setEditing(true)} />}
        </li>
      </ul>
    </Modal>
  )
}

/** A new note at a time (from the Planner's tap-a-slot menu). */
export function NewNoteModal({ at, onClose }: { at: Date; onClose: () => void }) {
  return (
    <Modal title={`📝 Note · ${noteTime(at)}`} onClose={onClose}>
      <NoteComposer at={() => at.toISOString()} rows={3} autoFocus onAdded={onClose} placeholder="What happened, a thought, a plan…" />
    </Modal>
  )
}
