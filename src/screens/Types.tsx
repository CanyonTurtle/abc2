import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { Modal } from '../components/ui'
import { uid, useStore } from '../store'
import type { EntityType, FieldDef, FieldType } from '../types'

const FIELD_TYPES: { v: FieldType; label: string }[] = [
  { v: 'text', label: 'Short text' },
  { v: 'longtext', label: 'Long text' },
  { v: 'number', label: 'Number' },
  { v: 'date', label: 'Date' },
  { v: 'select', label: 'Choice' },
  { v: 'checkbox', label: 'Checkbox' },
  { v: 'phone', label: 'Phone' },
  { v: 'email', label: 'Email' },
  { v: 'url', label: 'Link' },
]

const COLORS = ['#2f7dd1', '#8a56cc', '#d1702f', '#1f8a5c', '#b3407d', '#c9a227', '#4a8fa8', '#6b6b6b', '#d14545']

export function Types() {
  const types = useStore((s) => s.types)
  const entities = useStore((s) => s.entities)
  const [editing, setEditing] = useState<EntityType | null>(null)

  return (
    <div className="screen">
      <div className="crumbs">
        <Link to="/entities">← Search</Link>
      </div>
      <header className="screen-head">
        <div>
          <h1>Entity types</h1>
          <div className="muted">Built-in types plus your own. Every type gets notes, links and a timeline.</div>
        </div>
        <button
          className="btn primary"
          onClick={() =>
            setEditing({ id: uid(), name: '', plural: '', icon: '⭐', color: COLORS[5], fields: [] })
          }
        >
          ＋ Custom type
        </button>
      </header>
      <ul className="result-list">
        {types.map((t) => (
          <li key={t.id}>
            <button className="result" style={{ '--c': t.color } as CSSProperties} onClick={() => setEditing(t)}>
              <span className="result-icon">{t.icon}</span>
              <span className="result-main">
                <span className="result-title">{t.name}</span>
                <span className="muted small">
                  {t.fields.filter((f) => !f.system).map((f) => f.label).join(', ') || 'No custom fields'}
                </span>
              </span>
              <span className="result-meta muted small">
                {t.builtin && <span className="pill">built-in</span>}
                <span>{entities.filter((e) => e.typeId === t.id).length} records</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {editing && <TypeEditor initial={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function TypeEditor({ initial, onClose }: { initial: EntityType; onClose: () => void }) {
  const upsert = useStore((s) => s.upsertType)
  const del = useStore((s) => s.deleteType)
  const exists = useStore((s) => s.types.some((t) => t.id === initial.id))
  const count = useStore((s) => s.entities.filter((e) => e.typeId === initial.id).length)
  const [t, setT] = useState<EntityType>(initial)

  const setField = (i: number, patch: Partial<FieldDef>) =>
    setT({ ...t, fields: t.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) })
  const move = (i: number, d: number) => {
    const f = [...t.fields]
    const j = i + d
    if (j < 0 || j >= f.length) return
    ;[f[i], f[j]] = [f[j], f[i]]
    setT({ ...t, fields: f })
  }

  const save = () => {
    if (!t.name.trim()) return
    upsert({
      ...t,
      name: t.name.trim(),
      plural: t.plural.trim() || t.name.trim() + 's',
      fields: t.fields
        .filter((f) => f.label.trim())
        .map((f) => ({
          ...f,
          key: f.key || slug(f.label),
          options: f.type === 'select' ? (f.options ?? []).map((o) => o.trim()).filter(Boolean) : undefined,
        })),
    })
    onClose()
  }

  return (
    <Modal
      wide
      title={exists ? `Edit ${initial.name}` : 'New custom type'}
      onClose={onClose}
      footer={
        <>
          {exists && !t.builtin && (
            <button
              className="btn danger ghost"
              onClick={() => {
                if (confirm(`Delete the “${t.name}” type and its ${count} record(s)?`)) {
                  del(t.id)
                  onClose()
                }
              }}
            >
              Delete type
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
      <div className="form">
        <div className="row wrap">
          <label style={{ width: 70 }}>
            Icon
            <input value={t.icon} maxLength={4} onChange={(e) => setT({ ...t, icon: e.target.value })} />
          </label>
          <label>
            Name
            <input
              value={t.name}
              disabled={t.builtin}
              placeholder="e.g. Book, Recipe, Church calling"
              onChange={(e) => setT({ ...t, name: e.target.value })}
            />
          </label>
          <label>
            Plural
            <input
              value={t.plural}
              disabled={t.builtin}
              placeholder={t.name ? t.name + 's' : ''}
              onChange={(e) => setT({ ...t, plural: e.target.value })}
            />
          </label>
        </div>
        <div className="swatches">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className={'swatch' + (t.color === c ? ' sel' : '')}
              style={{ background: c }}
              onClick={() => setT({ ...t, color: c })}
              aria-label={`Color ${c}`}
            />
          ))}
        </div>

        <div className="label">Fields</div>
        <div className="field-editor">
          {t.fields.map((f, i) =>
            f.system ? null : (
              <div key={i} className="fe-row">
                <input
                  placeholder="Field label"
                  value={f.label}
                  onChange={(e) => setField(i, { label: e.target.value })}
                />
                <select value={f.type} onChange={(e) => setField(i, { type: e.target.value as FieldType })}>
                  {FIELD_TYPES.map((ft) => (
                    <option key={ft.v} value={ft.v}>
                      {ft.label}
                    </option>
                  ))}
                </select>
                {f.type === 'select' && (
                  <input
                    placeholder="Options, comma separated"
                    value={(f.options ?? []).join(',')}
                    onChange={(e) => setField(i, { options: e.target.value.split(',') })}
                  />
                )}
                <span className="fe-actions">
                  <button type="button" className="icon-btn" onClick={() => move(i, -1)} aria-label="Move up">
                    ↑
                  </button>
                  <button type="button" className="icon-btn" onClick={() => move(i, 1)} aria-label="Move down">
                    ↓
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setT({ ...t, fields: t.fields.filter((_, j) => j !== i) })}
                    aria-label="Remove field"
                  >
                    ✕
                  </button>
                </span>
              </div>
            ),
          )}
          <button
            type="button"
            className="btn small"
            onClick={() => setT({ ...t, fields: [...t.fields, { key: '', label: '', type: 'text' }] })}
          >
            ＋ Add field
          </button>
        </div>
      </div>
    </Modal>
  )
}

function slug(s: string) {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '') || 'field'
  ) + '_' + Math.random().toString(36).slice(2, 6)
}
