import { useState, type CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { tagHref } from '../lib/views'
import { asTagIds, tagsOf } from '../lib/fields'
import { COLORS } from '../lib/palette'
import { uid, useStore } from '../store'
import type { Tag } from '../types'
import { LookFields } from './Appearance'
import { Modal } from './ui'

export const newTag = (name = ''): Tag => ({ id: 'tag-' + uid(), name, color: COLORS[Math.floor(Math.random() * COLORS.length)] })

/** One tag as a small colored pill. `onOpen`: tapping it opens something (its collection). */
export function TagChip({ tag, onRemove, small, onOpen }: { tag: Tag; onRemove?: () => void; small?: boolean; onOpen?: () => void }) {
  // a span, not a link: tags sit inside rows that are links themselves
  const open = onOpen && {
    role: 'link',
    tabIndex: 0,
    title: `Everything tagged ${tag.name}`,
    onClick: (e: React.MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      onOpen()
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key !== 'Enter') return
      e.preventDefault()
      e.stopPropagation()
      onOpen()
    },
  }
  return (
    <span className={'tag-chip' + (small ? ' small' : '') + (onOpen ? ' tag-link' : '')} style={{ '--c': tag.color } as CSSProperties} {...open}>
      {tag.icon ? <span aria-hidden>{tag.icon}</span> : <span className="tag-dot" aria-hidden />}
      <span className="tag-name">{tag.name}</span>
      {onRemove && (
        <button type="button" className="tag-x" aria-label={`Remove ${tag.name}`} onClick={onRemove}>
          ✕
        </button>
      )}
    </span>
  )
}

/** A Tags field's value, read-only; tapping a tag opens everything tagged with it in the Library. */
export function TagList({ value, small, max }: { value: unknown; small?: boolean; max?: number }) {
  const all = useStore((s) => s.tags)
  const nav = useNavigate()
  const tags = tagsOf(value, all)
  if (!tags.length) return null
  const shown = max ? tags.slice(0, max) : tags
  return (
    <span className="tag-list">
      {shown.map((t) => (
        <TagChip key={t.id} tag={t} small={small} onOpen={() => nav(tagHref(t.id))} />
      ))}
      {tags.length > shown.length && <span className="muted small">+{tags.length - shown.length}</span>}
    </span>
  )
}

/** Choose tags: the chosen ones as removable pills, then a searchable list that can also create a tag. */
export function TagInput({ value, onChange, label = 'Tags' }: { value: unknown; onChange: (ids: string[]) => void; label?: string }) {
  const all = useStore((s) => s.tags)
  const upsertTag = useStore((s) => s.upsertTag)
  const ids = asTagIds(value).filter((id) => all.some((t) => t.id === id))
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const ql = q.trim().toLowerCase()
  const matches = all.filter((t) => !ql || t.name.toLowerCase().includes(ql))
  const exact = all.find((t) => t.name.toLowerCase() === ql)
  const toggle = (id: string) => onChange(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])
  const create = () => {
    const t = newTag(q.trim())
    upsertTag(t)
    onChange([...ids, t.id])
    setQ('')
  }
  return (
    <div className="tag-input">
      <div className="tag-list">
        {tagsOf(ids, all).map((t) => (
          <TagChip key={t.id} tag={t} onRemove={() => toggle(t.id)} />
        ))}
        <button type="button" className="tag-add" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Done' : ids.length ? '＋' : '＋ Add tag'}
        </button>
      </div>
      {open && (
        <div className="tag-panel">
          <input
            autoFocus
            placeholder={all.length ? 'Find or create a tag…' : 'Name a new tag…'}
            aria-label={`Search ${label.toLowerCase()}`}
            value={q}
            enterKeyHint="done"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              if (exact) toggle(exact.id), setQ('')
              else if (ql) create()
            }}
          />
          <ul className="tag-options">
            {matches.map((t) => {
              const on = ids.includes(t.id)
              return (
                <li key={t.id}>
                  <button type="button" className={'tag-option' + (on ? ' on' : '')} aria-pressed={on} onClick={() => toggle(t.id)}>
                    <span className="tag-check" aria-hidden>
                      {on ? '✓' : ''}
                    </span>
                    <TagChip tag={t} />
                  </button>
                </li>
              )
            })}
            {ql && !exact && (
              <li>
                <button type="button" className="tag-option create" onClick={create}>
                  <span className="tag-check" aria-hidden>
                    ＋
                  </span>
                  Create “{q.trim()}”
                </button>
              </li>
            )}
            {!ql && !all.length && <li className="muted small tag-empty">No tags yet: type a name to create one.</li>}
          </ul>
        </div>
      )}
    </div>
  )
}

/** Rename a tag, give it an emoji and a color, or delete it. */
export function TagEditor({ initial, onClose }: { initial: Tag; onClose: () => void }) {
  const upsert = useStore((s) => s.upsertTag)
  const del = useStore((s) => s.deleteTag)
  const exists = useStore((s) => s.tags.some((t) => t.id === initial.id))
  const uses = useStore((s) => s.entities.filter((e) => Object.values(e.fields).some((v) => asTagIds(v).includes(initial.id))).length)
  const [t, setT] = useState<Tag>(initial)
  const save = () => {
    if (!t.name.trim()) return
    upsert({ ...t, name: t.name.trim() })
    onClose()
  }
  return (
    <Modal
      title={exists ? 'Edit tag' : 'New tag'}
      onClose={onClose}
      footer={
        <>
          {exists && (
            <button
              className="btn danger ghost"
              onClick={() => {
                if (confirm(`Delete the “${initial.name}” tag? It comes off ${uses} record${uses === 1 ? '' : 's'}. This can't be undone.`)) {
                  del(t.id)
                  onClose()
                }
              }}
            >
              Delete
            </button>
          )}
          <span className="spacer" />
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save} disabled={!t.name.trim()}>
            Save
          </button>
        </>
      }
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <div className="row tag-edit-head">
          <TagChip tag={{ ...t, name: t.name || 'Tag' }} />
        </div>
        <label>
          Name
          <input autoFocus={!exists} value={t.name} placeholder="e.g. Close friend, Ward, Urgent" onChange={(e) => setT({ ...t, name: e.target.value })} />
        </label>
        <LookFields
          icon={t.icon || '∅'}
          color={t.color}
          defaultIcon="∅"
          onChange={(p) => setT({ ...t, ...('icon' in p ? { icon: p.icon } : {}), ...(p.color ? { color: p.color } : {}) })}
        />
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}

/** Every tag, with how many records carry it. */
export function TagManager() {
  const tags = useStore((s) => s.tags)
  const entities = useStore((s) => s.entities)
  const [editing, setEditing] = useState<Tag | null>(null)
  const counts = new Map<string, number>()
  for (const e of entities) for (const v of Object.values(e.fields)) for (const id of asTagIds(v)) counts.set(id, (counts.get(id) ?? 0) + 1)
  return (
    <>
      <header className="screen-head kinds-head">
        <div>
          <h2>Tags</h2>
          <div className="muted">Labels for any record with a Tags field. Filter by them in the Library.</div>
        </div>
        <button className="btn" onClick={() => setEditing(newTag())}>
          ＋ Tag
        </button>
      </header>
      {tags.length ? (
        <ul className="tag-manage">
          {tags.map((t) => (
            <li key={t.id}>
              <button className="tag-manage-row" onClick={() => setEditing(t)}>
                <TagChip tag={t} />
                <span className="muted small">{counts.get(t.id) ?? 0} {counts.get(t.id) === 1 ? 'record' : 'records'}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">No tags yet. Create them here, or straight from a record’s Tags field.</p>
      )}
      {editing && <TagEditor initial={editing} onClose={() => setEditing(null)} />}
    </>
  )
}
