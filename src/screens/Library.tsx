import { format, formatDistanceToNowStrict } from 'date-fns'
import { useMemo, useState, type CSSProperties } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { LookFields } from '../components/Appearance'
import { FilterEditor } from '../components/FilterEditor'
import { NewEntityModal } from '../components/NewEntity'
import { ImportContacts } from '../components/ImportContacts'
import { SpaceBadge } from '../components/Spaces'
import { Empty, Modal, chipFilter } from '../components/ui'
import { COLORS } from '../lib/palette'
import { isBlankValue, normPhone } from '../lib/fields'
import {
  buildCtx,
  describeCondition,
  filterFields,
  isComplete,
  matchesFilter,
  sameFilter,
  sortEntities,
  type FilterCtx,
} from '../lib/views'
import { chipList, linkedIds, lookOf, typeOf, uid, useStore, type Chip } from '../store'
import type { Entity, SavedView, ViewFilter } from '../types'

/**
 * The Library: everything you track, organized by the chips at the top
 * (saved views and types, in your order). The funnel builds an ad-hoc filter
 * that can be saved as a new view or written back to the current one.
 */
export function Library() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const chipId = params.get('chip') ?? (params.get('type') ? 'type:' + params.get('type') : 'all')
  const draftParam = params.get('f')

  const entities = useStore((s) => s.entities)
  const types = useStore((s) => s.types)
  const notes = useStore((s) => s.notes)
  const events = useStore((s) => s.events)
  const links = useStore((s) => s.links)
  const views = useStore((s) => s.views)
  const chipOrder = useStore((s) => s.chipOrder)
  const hiddenChips = useStore((s) => s.hiddenChips)
  const upsertView = useStore((s) => s.upsertView)

  const [creating, setCreating] = useState(false)
  const [importing, setImporting] = useState(false)
  const [funnel, setFunnel] = useState(false)
  const [viewEditor, setViewEditor] = useState<SavedView | null>(null)
  const [editingChips, setEditingChips] = useState(false)

  const chips = chipList({ types, views, chipOrder, hiddenChips })
  const activeView = chipId.startsWith('view:') ? views.find((v) => 'view:' + v.id === chipId) : undefined
  const base = useMemo(() => chipFilter(chipId, views), [chipId, views])
  const draft: ViewFilter = useMemo(() => {
    if (!draftParam) return base
    try {
      return { ...base, ...JSON.parse(draftParam) }
    } catch {
      return base
    }
  }, [draftParam, base])
  const dirty = !sameFilter(draft, base)

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) v ? next.set(k, v) : next.delete(k)
    next.delete('type') // legacy param, replaced by chip
    setParams(next, { replace: true })
  }
  const selectChip = (id: string) => update({ chip: id === 'all' ? null : id, f: null })
  const setDraft = (f: ViewFilter) => update({ f: sameFilter(f, base) ? null : JSON.stringify(f) })

  const eventKinds = useStore((st) => st.eventKinds)
  const ctx = useMemo(() => buildCtx({ types, links, notes, events, eventKinds }), [types, links, notes, events, eventKinds])
  const results = useMemo(() => search(entities, draft, q, ctx), [entities, draft, q, ctx])

  const counts = useMemo(() => {
    const m: Record<string, number> = {}
    for (const c of chips) {
      if (c.hidden) continue
      const f = chipFilter(c.id, views)
      m[c.id] = entities.filter((e) => matchesFilter(e, f, ctx)).length
    }
    return m
  }, [chips, views, entities, ctx])

  const fields = filterFields(types, draft.types)
  const summary = [
    draft.types.length ? draft.types.map((t) => typeOf(types, t).plural).join(' + ') : 'Everything',
    ...draft.conditions.filter(isComplete).map((c) => describeCondition(c, fields)),
    ...(draft.linkedTo.length
      ? ['linked to ' + draft.linkedTo.map((id) => entities.find((e) => e.id === id)?.title ?? '?').join(' or ')]
      : []),
  ]
  const activeConds = draft.conditions.filter(isComplete).length + (draft.linkedTo.length ? 1 : 0)

  const newDefaultType = draft.types.length === 1 ? draft.types[0] : 'person'

  return (
    <div className="screen library">
      <header className="screen-head library-head">
        <div>
          <h1>Library</h1>
          <div className="muted">The people, projects and things you care about</div>
        </div>
        <div className="row">
          <button className="btn ghost small" onClick={() => setImporting(true)}>
            Import
          </button>
          <Link className="btn ghost small" to="/types">
            Types
          </Link>
          <button className="btn primary" onClick={() => setCreating(true)}>
            ＋ New
          </button>
        </div>
      </header>

      <div className="search-row">
        <input
          className="search-input"
          type="search"
          enterKeyHint="search"
          placeholder={activeView ? `Search ${activeView.name}…` : 'Search names, fields and notes…'}
          value={q}
          onChange={(e) => update({ q: e.target.value || null })}
        />
        <button
          className={'btn funnel-btn' + (funnel ? ' on' : '') + (dirty ? ' dirty' : '')}
          onClick={() => setFunnel(!funnel)}
          aria-expanded={funnel}
          aria-label="Filter"
          title="Filter"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
            <path d="M3 5h18l-7 8v6l-4 2v-8z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          </svg>
          {activeConds > 0 && <span className="funnel-count">{activeConds}</span>}
        </button>
      </div>

      <div className="chip-bar" role="toolbar" aria-label="Views">
        {chips
          .filter((c) => !c.hidden)
          .map((c) => (
            <button
              key={c.id}
              className={'fchip' + (chipId === c.id ? ' sel' : '') + (c.kind === 'view' ? ' view' : '')}
              style={{ '--c': c.color } as CSSProperties}
              onClick={() => selectChip(c.id)}
              aria-pressed={chipId === c.id}
            >
              {c.kind !== 'all' && <span aria-hidden>{c.icon}</span>} {c.label} <span>{counts[c.id] ?? 0}</span>
            </button>
          ))}
        <button className="fchip add" onClick={() => setViewEditor(newView(draft))}>
          ＋ View
        </button>
        <button className="fchip edit" onClick={() => setEditingChips(true)} aria-label="Edit chips">
          ✎
        </button>
      </div>

      {(activeView || dirty) && (
        <div className="view-banner" style={{ '--c': activeView?.color ?? 'var(--accent)' } as CSSProperties}>
          <div className="view-banner-text">
            <strong>
              {activeView ? `${activeView.icon} ${activeView.name}` : 'Custom filter'}
              {dirty && activeView && <span className="pill">edited</span>}
            </strong>
            <span className="muted small">{summary.join(' · ')}</span>
          </div>
          <div className="row wrap-tight">
            {dirty && (
              <>
                <button className="btn small ghost" onClick={() => update({ f: null })}>
                  Reset
                </button>
                {activeView && (
                  <button className="btn small" onClick={() => upsertView({ ...activeView, filter: draft })}>
                    Update view
                  </button>
                )}
                <button className="btn small primary" onClick={() => setViewEditor(newView(draft))}>
                  Save as view
                </button>
              </>
            )}
            {activeView && !dirty && (
              <button className="btn small" onClick={() => setViewEditor(activeView)}>
                Edit view
              </button>
            )}
          </div>
        </div>
      )}

      {funnel && (
        <section className="card funnel-panel">
          <FilterEditor filter={draft} onChange={setDraft} />
        </section>
      )}

      {results.length === 0 ? (
        <Empty>
          {q ? `Nothing matches “${q}”.` : 'Nothing here yet.'}{' '}
          <button className="link-btn" onClick={() => setCreating(true)}>
            Create something
          </button>
        </Empty>
      ) : (
        <ul className="result-list">
          {results.map(({ e, hit }) => (
            <ResultRow key={e.id} e={e} hit={hit} q={q} ctx={ctx} sort={draft.sort} />
          ))}
        </ul>
      )}

      {importing && <ImportContacts onClose={() => setImporting(false)} />}
      {creating && <NewEntityModal defaultType={newDefaultType} onClose={() => setCreating(false)} />}
      {viewEditor && (
        <ViewEditor
          view={viewEditor}
          onClose={() => setViewEditor(null)}
          onSaved={(v) => {
            setViewEditor(null)
            selectChip('view:' + v.id)
          }}
          onDeleted={() => {
            setViewEditor(null)
            selectChip('all')
          }}
        />
      )}
      {editingChips && (
        <ChipBarEditor
          onClose={() => setEditingChips(false)}
          onEditView={(v) => {
            setEditingChips(false)
            setViewEditor(v)
          }}
          onNewView={() => {
            setEditingChips(false)
            setViewEditor(newView(draft))
          }}
        />
      )}
    </div>
  )
}

const newView = (filter: ViewFilter): SavedView => ({
  id: uid(),
  name: '',
  icon: '⭐',
  color: COLORS[Math.floor(Math.random() * COLORS.length)],
  filter,
})

function search(entities: Entity[], filter: ViewFilter, q: string, ctx: FilterCtx) {
  const ql = q.trim().toLowerCase()
  const matching = sortEntities(
    entities.filter((e) => matchesFilter(e, filter, ctx)),
    filter.sort,
    ctx,
  )
  if (!ql) return matching.map((e) => ({ e, hit: '' }))
  const scored: { e: Entity; hit: string; score: number }[] = []
  for (const e of matching) {
    const t = e.title.toLowerCase()
    if (t.includes(ql)) {
      scored.push({ e, hit: '', score: t.startsWith(ql) ? 3 : 2 })
      continue
    }
    const fieldHit = Object.values(e.fields)
      .flatMap((v) => (Array.isArray(v) ? v.map((x) => x.value) : typeof v === 'string' ? [v] : []))
      .find((v) => v.toLowerCase().includes(ql) || (/\d{3}/.test(ql) && normPhone(v).includes(normPhone(ql))))
    if (fieldHit) {
      scored.push({ e, hit: fieldHit, score: 1 })
      continue
    }
    const noteHit = (ctx.notesBy.get(e.id) ?? []).find((t) => t.toLowerCase().includes(ql))
    if (noteHit) scored.push({ e, hit: noteHit, score: 1 })
  }
  // keep the view's sort within each relevance tier (Array.sort is stable)
  return scored.sort((a, b) => b.score - a.score)
}

function ResultRow({ e, hit, q, ctx, sort }: { e: Entity; hit: string; q: string; ctx: FilterCtx; sort?: string }) {
  const types = useStore((s) => s.types)
  const links = useStore((s) => s.links)
  const t = typeOf(types, e.typeId)
  const look = lookOf(types, e)
  const nLinks = linkedIds(links, e.id).length
  const last = ctx.lastContact.get(e.id)
  const next = ctx.nextEvent.get(e.id)

  const subtitle = () => {
    const parts: string[] = []
    for (const f of t.fields) {
      if (f.system || f.type === 'longtext') continue
      const v = e.fields[f.key]
      if (f.hidden || isBlankValue(v)) continue
      parts.push(f.type === 'date' ? `${f.label}: ${format(new Date(String(v) + 'T12:00:00'), 'MMM d')}` : Array.isArray(v) ? (v.find((x) => x.value.trim())?.value ?? '') : String(v))
      if (parts.length >= 2) break
    }
    return parts.join(' · ')
  }

  return (
    <li>
      <Link to={`/entities/${e.id}`} className="result" style={{ '--c': look.color } as CSSProperties}>
        {look.icon || e.typeId !== 'task' ? (
          <span className="result-icon">{look.icon}</span>
        ) : (
          // no icon of its own: show whether it's actually done
          <span className={'result-icon task-box' + (e.fields.done ? ' done' : '')} aria-label={e.fields.done ? 'Done' : 'Not done'}>
            {e.fields.done ? '✓' : ''}
          </span>
        )}
        <span className="result-main">
          <span className={'result-title' + (e.typeId === 'task' && e.fields.done ? ' done' : '')}>
            {e.title} <SpaceBadge record={e} />
          </span>
          <span className="muted small">{hit ? `“…${snippet(hit, q)}…”` : subtitle() || t.name}</span>
        </span>
        <span className="result-meta muted small">
          {sort === 'nextEvent' ? (
            next && <span title="Next event">🗓 {format(next, 'MMM d')}</span>
          ) : sort === 'lastContact' ? (
            <span title="Last event">{last ? `⏱ ${formatDistanceToNowStrict(last)} ago` : '⏱ never'}</span>
          ) : (
            last && <span title="Last event">🗓 {format(last, 'MMM d')}</span>
          )}
          {nLinks > 0 && <span title="Linked records">🔗 {nLinks}</span>}
        </span>
      </Link>
    </li>
  )
}

function snippet(text: string, q: string) {
  const i = text.toLowerCase().indexOf(q.toLowerCase())
  const start = Math.max(0, i - 30)
  return text.slice(start, i + q.length + 40)
}

/* ---------- create / edit a saved view ---------- */

function ViewEditor({
  view,
  onClose,
  onSaved,
  onDeleted,
}: {
  view: SavedView
  onClose: () => void
  onSaved: (v: SavedView) => void
  onDeleted: () => void
}) {
  const exists = useStore((s) => s.views.some((v) => v.id === view.id))
  const upsertView = useStore((s) => s.upsertView)
  const deleteView = useStore((s) => s.deleteView)
  const [v, setV] = useState<SavedView>(view)
  const [tab, setTab] = useState<'look' | 'filter'>('look')

  const save = () => {
    if (!v.name.trim()) return
    const saved = { ...v, name: v.name.trim() }
    upsertView(saved)
    onSaved(saved)
  }

  return (
    <Modal
      wide
      title={exists ? 'Edit view' : 'New view'}
      onClose={onClose}
      footer={
        <>
          {exists && (
            <button
              className="btn danger ghost"
              onClick={() => {
                if (confirm(`Delete the “${view.name}” view? Records in it are not affected.`)) {
                  deleteView(view.id)
                  onDeleted()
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
          <button className="btn primary" onClick={save} disabled={!v.name.trim()}>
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
        <div className="row view-name-row" style={{ '--c': v.color } as CSSProperties}>
          <span className="detail-icon">{v.icon}</span>
          <input
            className="title-input"
            autoFocus={!exists}
            placeholder="View name, e.g. Ward members, Book club"
            value={v.name}
            onChange={(e) => setV({ ...v, name: e.target.value })}
          />
        </div>
        <div className="seg kind-seg" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'look'} className={tab === 'look' ? 'sel' : ''} onClick={() => setTab('look')}>
            Icon &amp; color
          </button>
          <button type="button" role="tab" aria-selected={tab === 'filter'} className={tab === 'filter' ? 'sel' : ''} onClick={() => setTab('filter')}>
            Filter
          </button>
        </div>
        {tab === 'look' ? (
          <LookFields icon={v.icon} color={v.color} onChange={(p) => setV({ ...v, ...(p.icon && { icon: p.icon }), ...(p.color && { color: p.color }) })} />
        ) : (
          <FilterEditor filter={v.filter} onChange={(filter) => setV({ ...v, filter })} />
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}

/* ---------- reorder / hide chips ---------- */

function ChipBarEditor({
  onClose,
  onEditView,
  onNewView,
}: {
  onClose: () => void
  onEditView: (v: SavedView) => void
  onNewView: () => void
}) {
  const types = useStore((s) => s.types)
  const views = useStore((s) => s.views)
  const chipOrder = useStore((s) => s.chipOrder)
  const hiddenChips = useStore((s) => s.hiddenChips)
  const setChips = useStore((s) => s.setChips)
  const chips = chipList({ types, views, chipOrder, hiddenChips })

  const save = (list: Chip[]) =>
    setChips(
      list.map((c) => c.id),
      list.filter((c) => c.hidden).map((c) => c.id),
    )
  const move = (i: number, d: number) => {
    const j = i + d
    if (j < 0 || j >= chips.length) return
    const next = [...chips]
    ;[next[i], next[j]] = [next[j], next[i]]
    save(next)
  }
  const toggle = (i: number) => save(chips.map((c, k) => (k === i ? { ...c, hidden: !c.hidden } : c)))

  return (
    <Modal
      title="Edit chips"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onNewView}>
            ＋ New view
          </button>
          <span className="spacer" />
          <button className="btn primary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <p className="muted small" style={{ marginTop: 0 }}>
        Reorder, hide or edit the chips at the top of the Library. The order is also used when tagging events and tasks.
      </p>
      <ul className="chip-editor">
        {chips.map((c, i) => {
          const view = c.kind === 'view' ? views.find((v) => 'view:' + v.id === c.id) : undefined
          return (
            <li key={c.id} className={c.hidden ? 'hidden' : ''} style={{ '--c': c.color } as CSSProperties}>
              <span className="ce-icon">{c.kind === 'all' ? '✱' : c.icon}</span>
              <span className="ce-label">
                {c.label}
                <span className="muted small"> · {c.kind === 'view' ? 'view' : c.kind === 'type' ? 'type' : 'everything'}</span>
              </span>
              {view && (
                <button className="icon-btn" aria-label={`Edit ${c.label}`} onClick={() => onEditView(view)}>
                  ✎
                </button>
              )}
              {c.kind !== 'all' && (
                <button className="icon-btn" aria-label={c.hidden ? `Show ${c.label}` : `Hide ${c.label}`} onClick={() => toggle(i)}>
                  {c.hidden ? '🙈' : '👁'}
                </button>
              )}
              <button className="icon-btn" aria-label={`Move ${c.label} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                ↑
              </button>
              <button className="icon-btn" aria-label={`Move ${c.label} down`} disabled={i === chips.length - 1} onClick={() => move(i, 1)}>
                ↓
              </button>
            </li>
          )
        })}
      </ul>
    </Modal>
  )
}
