import { format } from 'date-fns'
import { useMemo, useState, type CSSProperties } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { NewEntityModal } from '../components/NewEntity'
import { Empty } from '../components/ui'
import { linkedIds, lookOf, typeOf, useStore } from '../store'
import type { Entity } from '../types'

export function Search() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const typeFilter = params.get('type') ?? ''
  const [creating, setCreating] = useState(false)
  const [showDone, setShowDone] = useState(false)

  const entities = useStore((s) => s.entities)
  const types = useStore((s) => s.types)
  const notes = useStore((s) => s.notes)
  const events = useStore((s) => s.events)
  const links = useStore((s) => s.links)

  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) v ? next.set(k, v) : next.delete(k)
    setParams(next, { replace: true })
  }

  const results = useMemo(() => {
    const ql = q.trim().toLowerCase()
    const notesBy = new Map<string, string[]>()
    for (const n of notes) notesBy.set(n.entityId, [...(notesBy.get(n.entityId) ?? []), n.text])
    return entities
      .filter((e) => !typeFilter || e.typeId === typeFilter)
      .filter((e) => showDone || !(e.typeId === 'task' && e.fields.done))
      .map((e) => {
        if (!ql) return { e, score: 0, hit: '' }
        if (e.title.toLowerCase().includes(ql))
          return { e, score: e.title.toLowerCase().startsWith(ql) ? 3 : 2, hit: '' }
        const fieldHit = Object.values(e.fields).find((v) => typeof v === 'string' && v.toLowerCase().includes(ql))
        if (fieldHit) return { e, score: 1, hit: String(fieldHit) }
        const noteHit = (notesBy.get(e.id) ?? []).find((t) => t.toLowerCase().includes(ql))
        if (noteHit) return { e, score: 1, hit: noteHit }
        return null
      })
      .filter((x): x is { e: Entity; score: number; hit: string } => !!x)
      .sort((a, b) => b.score - a.score || b.e.updatedAt.localeCompare(a.e.updatedAt))
  }, [entities, notes, q, typeFilter, showDone])

  const counts = useMemo(() => {
    const m: Record<string, number> = {}
    for (const e of entities) m[e.typeId] = (m[e.typeId] ?? 0) + 1
    return m
  }, [entities])

  const lastEventFor = (id: string) => {
    let last: string | null = null
    const nowIso = new Date().toISOString()
    for (const ev of events) if (ev.entityIds.includes(id) && ev.start <= nowIso && (!last || ev.start > last)) last = ev.start
    return last
  }

  const subtitle = (e: Entity) => {
    const t = typeOf(types, e.typeId)
    const parts: string[] = []
    for (const f of t.fields) {
      if (f.system || f.type === 'longtext') continue
      const v = e.fields[f.key]
      if (v === null || v === undefined || v === '' || v === false) continue
      parts.push(f.type === 'date' ? `${f.label}: ${format(new Date(String(v) + 'T12:00:00'), 'MMM d')}` : String(v))
      if (parts.length >= 2) break
    }
    return parts.join(' · ')
  }

  return (
    <div className="screen">
      <header className="screen-head">
        <div>
          <h1>Search</h1>
          <div className="muted">{entities.length} records across {types.length} types</div>
        </div>
        <div className="row">
          <Link className="btn ghost" to="/types">
            Manage types
          </Link>
          <button className="btn primary" onClick={() => setCreating(true)}>
            ＋ New
          </button>
        </div>
      </header>

      <input
        className="search-input"
        autoFocus
        placeholder="Search people, projects, goals, tasks, notes…"
        value={q}
        onChange={(e) => update({ q: e.target.value })}
      />

      <div className="filter-chips">
        <button className={'fchip' + (!typeFilter ? ' sel' : '')} onClick={() => update({ type: '' })}>
          All <span>{entities.length}</span>
        </button>
        {types.map((t) => (
          <button
            key={t.id}
            className={'fchip' + (typeFilter === t.id ? ' sel' : '')}
            style={{ '--c': t.color } as CSSProperties}
            onClick={() => update({ type: typeFilter === t.id ? '' : t.id })}
          >
            {t.icon} {t.plural} <span>{counts[t.id] ?? 0}</span>
          </button>
        ))}
        {(typeFilter === '' || typeFilter === 'task') && (
          <label className="check small">
            <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> show
            completed tasks
          </label>
        )}
      </div>

      {results.length === 0 ? (
        <Empty>
          {q ? `Nothing matches “${q}”.` : 'Nothing here yet.'}{' '}
          <button className="link-btn" onClick={() => setCreating(true)}>
            Create something
          </button>
        </Empty>
      ) : (
        <ul className="result-list">
          {results.map(({ e, hit }) => {
            const t = typeOf(types, e.typeId)
            const look = lookOf(types, e)
            const nLinks = linkedIds(links, e.id).length
            const last = lastEventFor(e.id)
            return (
              <li key={e.id}>
                <Link to={`/entities/${e.id}`} className="result" style={{ '--c': look.color } as CSSProperties}>
                  <span className="result-icon">{look.icon}</span>
                  <span className="result-main">
                    <span className={'result-title' + (e.typeId === 'task' && e.fields.done ? ' done' : '')}>
                      {e.title}
                    </span>
                    <span className="muted small">{hit ? `“…${snippet(hit, q)}…”` : subtitle(e) || t.name}</span>
                  </span>
                  <span className="result-meta muted small">
                    {last && <span title="Last event">🗓 {format(new Date(last), 'MMM d')}</span>}
                    {nLinks > 0 && <span title="Linked records">🔗 {nLinks}</span>}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}

      {creating && (
        <NewEntityModal defaultType={typeFilter || 'person'} onClose={() => setCreating(false)} />
      )}
    </div>
  )
}

function snippet(text: string, q: string) {
  const i = text.toLowerCase().indexOf(q.toLowerCase())
  const start = Math.max(0, i - 30)
  return text.slice(start, i + q.length + 40)
}
