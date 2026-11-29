import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { Modal } from '../components/ui'
import { FieldsEditor, finalizeFields } from '../components/FieldsEditor'
import { TagManager } from '../components/Tags'
import { COLORS } from '../lib/palette'
import { uid, useStore } from '../store'
import type { EntityType, EventKind, OutcomeMode } from '../types'



export function Types() {
  const types = useStore((s) => s.types)
  const entities = useStore((s) => s.entities)
  const [editing, setEditing] = useState<EntityType | null>(null)

  return (
    <div className="screen">
      <div className="crumbs">
        <Link to="/library">← Library</Link>
      </div>
      <header className="screen-head">
        <div>
          <h1>Entity types</h1>
          <div className="muted">Built-in types plus your own. Every type gets notes, links and a timeline.</div>
        </div>
        <button
          className="btn primary"
          onClick={() =>
            setEditing({ id: uid(), name: '', plural: '', icon: '⭐', color: COLORS[4], fields: [] })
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
      <EventKinds />
      <TagManager />
    </div>
  )
}

const MODES: { v: OutcomeMode; label: string; hint: string }[] = [
  { v: 'required', label: 'Mark each one', hint: 'Counts only once you mark it happened (e.g. workouts); the planner asks “Did these happen?” about past ones' },
  { v: 'auto', label: 'Counts unless cancelled', hint: 'Counts once it’s past, without asking; mark the ones that fell through' },
  { v: 'log', label: 'Just a log', hint: 'A record of something done (meals, readings); nothing to mark' },
]

/** Kinds of event: their look, their fields and whether you record if they happened. */
function EventKinds() {
  const kinds = useStore((s) => s.eventKinds)
  const events = useStore((s) => s.events)
  const [editing, setEditing] = useState<EventKind | null>(null)
  return (
    <>
      <header className="screen-head kinds-head">
        <div>
          <h2>Event kinds</h2>
          <div className="muted">
            Give events a kind to track them over time: its fields (distance, calories…) and whether it happened.
          </div>
        </div>
        <button
          className="btn"
          onClick={() => setEditing({ id: 'kind-' + uid(), name: '', icon: '⭐', color: COLORS[2], outcome: 'required', fields: [] })}
        >
          ＋ Event kind
        </button>
      </header>
      <ul className="result-list">
        {kinds.map((k) => (
          <li key={k.id}>
            <button className="result" style={{ '--c': k.color } as CSSProperties} onClick={() => setEditing(k)}>
              <span className="result-icon">{k.icon}</span>
              <span className="result-main">
                <span className="result-title">{k.name}</span>
                <span className="muted small">
                  {k.checkin ? 'Check-ins' : MODES.find((m) => m.v === k.outcome)?.label}
                  {k.fields.length ? ' · ' + k.fields.map((f) => f.label).join(', ') : ''}
                </span>
              </span>
              <span className="result-meta muted small">{events.filter((e) => e.kind === k.id).length} events</span>
            </button>
          </li>
        ))}
      </ul>
      {editing && <KindEditor initial={editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function KindEditor({ initial, onClose }: { initial: EventKind; onClose: () => void }) {
  const upsert = useStore((s) => s.upsertKind)
  const del = useStore((s) => s.deleteKind)
  const exists = useStore((s) => s.eventKinds.some((k) => k.id === initial.id))
  const count = useStore((s) => s.events.filter((e) => e.kind === initial.id).length)
  const [k, setK] = useState<EventKind>(initial)
  const save = () => {
    if (!k.name.trim()) return
    upsert({ ...k, name: k.name.trim(), fields: finalizeFields(k.fields) })
    onClose()
  }
  return (
    <Modal
      wide
      title={exists ? `Edit ${initial.name}` : 'New event kind'}
      onClose={onClose}
      footer={
        <>
          {exists && (
            <button
              className="btn danger ghost"
              onClick={() => {
                if (confirm(`Delete “${k.name}”? Its ${count} event(s) stay, without a kind.`)) {
                  del(k.id)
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
          <button className="btn primary" onClick={save} disabled={!k.name.trim()}>
            Save
          </button>
        </>
      }
    >
      <div className="form">
        <div className="row wrap">
          <label style={{ width: 70 }}>
            Icon
            <input value={k.icon} maxLength={4} onChange={(e) => setK({ ...k, icon: e.target.value })} />
          </label>
          <label>
            Name
            <input value={k.name} placeholder="e.g. Workout, Food log, Teaching visit" onChange={(e) => setK({ ...k, name: e.target.value })} />
          </label>
        </div>
        <div className="swatches">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className={'swatch' + (k.color === c ? ' sel' : '')}
              style={{ background: c }}
              onClick={() => setK({ ...k, color: c })}
              aria-label={`Color ${c}`}
            />
          ))}
        </div>
        <label className="check kind-checkin">
          <input type="checkbox" checked={!!k.checkin} onChange={(e) => setK({ ...k, checkin: e.target.checked, ...(e.target.checked ? { outcome: 'log' } : {}) })} />
          <span>
            Check-ins
            <span className="muted small"> · quick logs of a habit (a glass of water, a chapter read): tallied on the Plan tab and on goals, never on the schedule or the calendar</span>
          </span>
        </label>
        {!k.checkin && <div className="label">Did it happen?</div>}
        {!k.checkin && <div className="mode-list">
          {MODES.map((m) => (
            <label key={m.v} className="check">
              <input type="radio" name="mode" checked={k.outcome === m.v} onChange={() => setK({ ...k, outcome: m.v })} />
              <span>
                {m.label}
                <span className="muted small"> · {m.hint}</span>
              </span>
            </label>
          ))}
        </div>}
        <div className="label">Fields</div>
        <FieldsEditor fields={k.fields} onChange={(fields) => setK({ ...k, fields })} />
      </div>
    </Modal>
  )
}

function TypeEditor({ initial, onClose }: { initial: EntityType; onClose: () => void }) {
  const upsert = useStore((s) => s.upsertType)
  const del = useStore((s) => s.deleteType)
  const exists = useStore((s) => s.types.some((t) => t.id === initial.id))
  const count = useStore((s) => s.entities.filter((e) => e.typeId === initial.id).length)
  const [t, setT] = useState<EntityType>(initial)


  const save = () => {
    if (!t.name.trim()) return
    upsert({
      ...t,
      name: t.name.trim(),
      plural: t.plural.trim() || t.name.trim() + 's',
      fields: finalizeFields(t.fields),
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
        {t.builtin && (
          <p className="muted small">
            🔒 fields are part of Casebook’s data model (the app and contact imports rely on them), so they can’t be
            renamed, changed or deleted; you can hide them or reorder them. Add your own fields below.
          </p>
        )}
        <FieldsEditor fields={t.fields} onChange={(fields) => setT({ ...t, fields })} />
      </div>
    </Modal>
  )
}

