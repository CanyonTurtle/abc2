import { format, formatDistanceToNowStrict } from 'date-fns'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { BulkDelete, BulkEdit, BulkTag } from '../components/BulkEdit'
import { TagList } from '../components/Tags'
import { LookFields } from '../components/Appearance'
import { FilterEditor, type FilterSection } from '../components/FilterEditor'
import { NewEntityModal } from '../components/NewEntity'
import { ImportContacts } from '../components/ImportContacts'
import { isNote, noteAt } from '../lib/notes'
import { SpaceBadge } from '../components/Spaces'
import { Empty, Modal, chipFilter } from '../components/ui'
import { COLORS } from '../lib/palette'
import { asList, asTagIds, isBlankValue, normPhone, tagsOf } from '../lib/fields'
import {
  buildCtx,
  describeCondition,
  filterFields,
  isComplete,
  matchesFilter,
  sameFilter,
  filterChanges,
  sortEntities,
  SORTS,
  EVENTS,
  EVENTS_LOOK,
  matchingEvents,
  sortEvents,
  typeWords,
  type FilterCtx,
} from '../lib/views'
import { PlanItemEditor, eventTarget } from '../components/EventEditor'
import { personOf } from '../lib/people'
import { chipList, linkedIds, lookOf, typeOf, uid, useStore, type Chip } from '../store'
import type { CalEvent, Entity, EventKind, SavedView, Tag, ViewFilter } from '../types'

/**
 * The Library: everything you track, organized by the chips at the top
 * (saved views and types, in your order). The funnel builds an ad-hoc filter
 * that can be saved as a new view or written back to the current one.
 */
/** The view you were last on (chip and filter), remembered on this device; search text isn't kept. */
const LAST_VIEW = 'casebook-library-view'
const VIEW_PARAMS = ['chip', 'f']
function readLastView(): string {
  try {
    return localStorage.getItem(LAST_VIEW) ?? ''
  } catch {
    return ''
  }
}
function saveLastView(params: URLSearchParams) {
  const keep = new URLSearchParams()
  for (const k of VIEW_PARAMS) if (params.get(k)) keep.set(k, params.get(k)!)
  try {
    if (keep.size) localStorage.setItem(LAST_VIEW, keep.toString())
    else localStorage.removeItem(LAST_VIEW)
  } catch {
    /* private mode: just don't remember */
  }
}

/** Opening the Library without a view (the tab bar, "Back to the Library") returns to the last one. */
export function Library() {
  const [params] = useSearchParams()
  const views = useStore((s) => s.views)
  const types = useStore((s) => s.types)
  if (![...params.keys()].length) {
    const last = new URLSearchParams(readLastView())
    const chip = last.get('chip')
    // a view or type that's gone since: back to All
    const exists = !chip || (chip.startsWith('view:') ? views.some((v) => 'view:' + v.id === chip) : types.some((t) => 'type:' + t.id === chip))
    if (last.size && exists) return <Navigate to={'/library?' + last.toString()} replace />
  }
  return <LibraryScreen />
}

function LibraryScreen() {
  const [params, setParams] = useSearchParams()
  // remember the view (chip and filter) as it changes
  const viewKey = VIEW_PARAMS.map((k) => params.get(k) ?? '').join('\n') + '\n' + (params.get('type') ?? '')
  useEffect(() => {
    const p = new URLSearchParams(params)
    if (p.get('type') && !p.get('chip')) p.set('chip', 'type:' + p.get('type'))
    saveLastView(p)
  }, [viewKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const q = params.get('q') ?? ''
  const chipId = params.get('chip') ?? (params.get('type') ? 'type:' + params.get('type') : 'all')
  const draftParam = params.get('f')

  const entities = useStore((s) => s.entities)
  const types = useStore((s) => s.types)
  const events = useStore((s) => s.events)
  const links = useStore((s) => s.links)
  const views = useStore((s) => s.views)
  const chipOrder = useStore((s) => s.chipOrder)
  const hiddenChips = useStore((s) => s.hiddenChips)
  const upsertView = useStore((s) => s.upsertView)
  const spaces = useStore((s) => s.spaces)

  const [creating, setCreating] = useState(false)
  const [importing, setImporting] = useState(false)
  const [menu, setMenu] = useState<'filter' | null>(null)
  const [section, setSection] = useState<FilterSection | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  // close the menus on a tap outside them
  useEffect(() => {
    if (!menu) return
    const close = (e: PointerEvent) => {
      if (!e.composedPath().includes(menuRef.current!)) setMenu(null)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [menu])
  useEffect(() => setSection(null), [menu])
  const [viewEditor, setViewEditor] = useState<SavedView | null>(null)
  // multi-select: null when not selecting
  const [sel, setSel] = useState<Set<string> | null>(null)
  const [bulk, setBulk] = useState<'menu' | 'edit' | 'tag' | 'untag' | 'delete' | null>(null)

  const [flash, setFlash] = useState('')
  useEffect(() => {
    if (!flash) return
    const t = setTimeout(() => setFlash(''), 3500)
    return () => clearTimeout(t)
  }, [flash])
  const tags = useStore((s) => s.tags)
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
    // always name the chip (All too): an empty URL means "open the last view"
    if (!next.get('chip')) next.set('chip', chipId)
    setParams(next, { replace: true })
  }
  const selectChip = (id: string) => update({ chip: id, f: null })
  // a condition you're still filling in isn't a change yet, but it has to stay on screen
  const setDraft = (f: ViewFilter) => update({ f: sameFilter(f, base) && f.conditions.length === base.conditions.length ? null : JSON.stringify(f) })

  const eventKinds = useStore((st) => st.eventKinds)
  const ctx = useMemo(() => buildCtx({ types, links, entities, events, eventKinds }), [types, links, entities, events, eventKinds])
  const results = useMemo(() => search(entities, draft, q, ctx, tags), [entities, draft, q, ctx, tags])
  const evResults = useMemo(() => searchEvents(events, draft, q, ctx, eventKinds), [events, draft, q, ctx, eventKinds])
  const [openEvent, setOpenEvent] = useState<CalEvent | null>(null)
  const total = results.length + evResults.length
  // only what's on screen counts as selected (a search can hide selected records)
  const selected = useMemo(() => (sel ? results.map((r) => r.e).filter((e) => sel.has(e.id)) : []), [sel, results])
  const toggleSel = (id: string) =>
    setSel((cur) => {
      const next = new Set(cur ?? [])
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const startSel = (id?: string) => setSel((cur) => new Set([...(cur ?? []), ...(id ? [id] : [])]))
  useEffect(() => {
    if (!sel) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !bulk && setSel(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sel, bulk])

  // how many records each chip finds (shown on the chips and in the menu)
  const counts = useMemo(() => {
    const m: Record<string, number> = {}
    for (const c of chips) {
      const f = chipFilter(c.id, views)
      m[c.id] = entities.filter((e) => matchesFilter(e, f, ctx)).length + matchingEvents(events, f, eventKinds, ctx).length
    }
    return m
  }, [chips, views, entities, ctx, events, eventKinds])
  const setChips = useStore((s) => s.setChips)
  const toggleChip = (id: string) =>
    setChips(
      chips.map((c) => c.id),
      hiddenChips.includes(id) ? hiddenChips.filter((x) => x !== id) : [...hiddenChips, id],
    )
  const visibleChips = chips.filter((c) => !c.hidden)
  const activeChip = chips.find((c) => c.id === chipId)
  const pickView = (id: string) => {
    selectChip(id)
    setMenu(null)
  }
  const sections: { key: FilterSection; label: string; value: string }[] = [
    { key: 'type', label: 'Type', value: draft.types.length ? typeWords(types, draft.types).join(', ') : 'Everything' },
    ...(spaces.length > 1
      ? [{ key: 'space' as const, label: 'Space', value: draft.spaces?.length ? draft.spaces.map((id) => spaces.find((x) => x.id === id)?.name ?? '?').join(', ') : 'Any' }]
      : []),
    { key: 'where', label: 'Conditions', value: draft.conditions.filter(isComplete).length ? `${draft.conditions.filter(isComplete).length} active` : 'None' },
    { key: 'linked', label: 'Linked to', value: draft.linkedTo.length ? draft.linkedTo.map((id) => entities.find((e) => e.id === id)?.title ?? '?').join(', ') : 'Anything' },
    { key: 'sort', label: 'Sort', value: SORTS.find((x) => x.key === (draft.sort ?? 'updated'))?.label ?? '' },
  ]

  const fields = filterFields(types, draft.types)
  const summary = [
    draft.types.length ? typeWords(types, draft.types).join(' + ') : 'Everything',
    ...draft.conditions.filter(isComplete).map((c) => describeCondition(c, fields, tags, entities)),
    ...(draft.linkedTo.length
      ? ['linked to ' + draft.linkedTo.map((id) => entities.find((e) => e.id === id)?.title ?? '?').join(' or ')]
      : []),
  ]
  // the badge counts changes from where you started (a saved view, or everything); an untouched view shows none
  const changes = filterChanges(draft, base)
  const activeConds = changes.count

  const newDefaultType = draft.types.length === 1 && draft.types[0] !== EVENTS ? draft.types[0] : 'person'

  return (
    <div className="screen library">
      {sel ? (
        <header className="screen-head library-head select-head">
          <button className="btn ghost small" onClick={() => setSel(null)}>
            Cancel
          </button>
          <h1 aria-live="polite">{selected.length} selected</h1>
          <div className="row">
            <button className="btn ghost small" disabled={selected.length === results.length} onClick={() => setSel(new Set(results.map((r) => r.e.id)))}>
              All
            </button>
            <button className="btn ghost small" disabled={!selected.length} onClick={() => setSel(new Set())}>
              None
            </button>
          </div>
        </header>
      ) : (
      <header className="screen-head library-head">
        <h1>Library</h1>
        <div className="row">
          <button className="btn ghost small" onClick={() => startSel()} disabled={!results.length}>
            Select
          </button>
          <button className="btn primary" onClick={() => setCreating(true)}>
            ＋ New
          </button>
        </div>
      </header>
      )}

      <div className="search-row" ref={menuRef}>
        <input
          className="search-input"
          type="search"
          enterKeyHint="search"
          placeholder={activeView ? 'Search this view…' : 'Search…'}
          value={q}
          onChange={(e) => update({ q: e.target.value || null })}
        />
        <button
          className={'btn funnel-btn' + (menu === 'filter' ? ' on' : '') + (dirty ? ' dirty' : '')}
          onClick={() => setMenu(menu === 'filter' ? null : 'filter')}
          aria-expanded={menu === 'filter'}
          aria-label="Filter"
          title="Filter"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
            <path d="M3 5h18l-7 8v6l-4 2v-8z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          </svg>
          {activeConds > 0 && <span className="funnel-count">{activeConds}</span>}
        </button>

        {menu === 'filter' && (
          <div className="dropdown filter-menu" role="dialog" aria-label="Filter">
            {!section ? (
              <>
                <ul className="menu-list">
                  {sections.map((sec) => (
                    <li key={sec.key}>
                      <button className="menu-item" onClick={() => setSection(sec.key)}>
                        <span>
                          {sec.label}
                          {changes.changed[sec.key] && (
                            <span className="changed-dot" title={activeView ? `Changed from “${activeView.name}”` : 'Filtered'} aria-label="changed" />
                          )}
                        </span>
                        <span className="muted small menu-value">{sec.value}</span>
                        <span aria-hidden className="muted">›</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {dirty && (
                  <div className="menu-foot">
                    <button className="btn small ghost" onClick={() => update({ f: null })}>
                      Reset
                    </button>
                    <span className="spacer" />
                    {activeView && (
                      <button className="btn small" onClick={() => (upsertView({ ...activeView, filter: draft }), update({ f: null }), setMenu(null))}>
                        Update view
                      </button>
                    )}
                    <button className="btn small primary" onClick={() => (setMenu(null), setViewEditor(newView(draft)))}>
                      Save as new
                    </button>
                  </div>
                )}
                <div className="menu-divider" role="separator">
                  <span>Views</span>
                </div>
                <ul className="menu-list view-list">
                  {chips.map((c) => {
                    const view = c.kind === 'view' ? views.find((v) => 'view:' + v.id === c.id) : undefined
                    return (
                      <li key={c.id} className="view-row" style={{ '--c': c.color } as CSSProperties}>
                        <button className={'menu-item' + (chipId === c.id ? ' sel' : '')} onClick={() => pickView(c.id)}>
                          <span>
                            {c.kind === 'all' ? 'All records' : (
                              <>
                                <span aria-hidden className="view-dot">
                                  {c.icon}
                                </span>{' '}
                                {c.label}
                              </>
                            )}
                            {c.kind === 'system' && <span className="muted small"> · built-in</span>}
                          </span>
                          <span className="muted small">{counts[c.id] ?? 0}</span>
                        </button>
                        {/* keep the counts in one column: rows without a button get a blank one */}
                        {!view && <span className="icon-btn spacer" aria-hidden />}
                        {c.kind === 'all' && <span className="icon-btn spacer" aria-hidden />}
                        {view && (
                          <button className="icon-btn" aria-label={`Edit ${c.label}`} title="Edit view" onClick={() => (setMenu(null), setViewEditor(view))}>
                            ✎
                          </button>
                        )}
                        {c.kind !== 'all' && (
                          <button
                            className={'icon-btn chip-toggle' + (c.hidden ? '' : ' on')}
                            aria-pressed={!c.hidden}
                            aria-label={`Show ${c.label} as a chip`}
                            title={c.hidden ? 'Show as a chip' : 'Hide its chip'}
                            onClick={() => toggleChip(c.id)}
                          >
                            {c.hidden ? '🙈' : '👁'}
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
                <div className="menu-actions">
                  {(dirty || chipId === 'all') && (
                    <button className="link-btn small" onClick={() => (setMenu(null), setViewEditor(newView(draft)))}>
                      ＋ Save current filter as a view
                    </button>
                  )}
                  <button className="link-btn small" onClick={() => (setMenu(null), setEditingChips(true))}>
                    Reorder views…
                  </button>
                  <Link className="link-btn small" to="/types">
                    Types, event kinds &amp; tags…
                  </Link>
                </div>
              </>
            ) : (
              <>
                <button className="menu-back" onClick={() => setSection(null)}>
                  ‹ {sections.find((x) => x.key === section)?.label}
                </button>
                <FilterEditor filter={draft} onChange={setDraft} section={section} />
              </>
            )}
          </div>
        )}

      </div>

      {visibleChips.length > 1 && (
        <div className="chip-bar" role="toolbar" aria-label="Views">
          {visibleChips.map((c) => (
            <button
              key={c.id}
              className={'fchip' + (chipId === c.id ? ' sel' : '')}
              style={{ '--c': c.color } as CSSProperties}
              onClick={() => selectChip(c.id)}
              aria-pressed={chipId === c.id}
            >
              {c.kind !== 'all' && <span aria-hidden>{c.icon}</span>} {c.label} <span className="chip-count">{counts[c.id] ?? 0}</span>
            </button>
          ))}
        </div>
      )}

      {(dirty || q || (activeChip?.hidden && chipId !== 'all')) && (
        <div className="result-meta-line muted small">
          {total} {total === 1 ? 'result' : 'results'} · {activeChip && chipId !== 'all' ? `${activeChip.icon} ${activeChip.label}${dirty ? ' (edited) · ' : ''}` : ''}
          {(dirty || chipId === 'all') && summary.join(' · ')}
          {dirty ? (
            <>
              {' · '}
              <button className="link-btn small" onClick={() => update({ f: null })}>
                reset
              </button>
            </>
          ) : (
            chipId !== 'all' && (
              <>
                {' · '}
                <button className="link-btn small" onClick={() => selectChip('all')}>
                  show all
                </button>
              </>
            )
          )}
        </div>
      )}

      {total === 0 ? (
        <Empty>
          {q ? `Nothing matches “${q}”.` : 'Nothing here yet.'}{' '}
          <button className="link-btn" onClick={() => setCreating(true)}>
            Create something
          </button>
        </Empty>
      ) : (
        <ul className={'result-list' + (sel ? ' selecting' : '')}>
          {results.map(({ e, hit }) => (
            <ResultRow
              key={e.id}
              e={e}
              hit={hit}
              q={q}
              ctx={ctx}
              sort={draft.sort}
              selected={sel ? sel.has(e.id) : undefined}
              onToggle={() => toggleSel(e.id)}
              onLongPress={() => startSel(e.id)}
            />
          ))}
        </ul>
      )}
      {evResults.length > 0 && (
        <>
          {results.length > 0 && <h3 className="result-section">🗓 Events</h3>}
          <ul className="result-list events">
            {evResults.map(({ ev, hit }) => (
              <EventResultRow key={ev.id} ev={ev} hit={hit} q={q} onOpen={() => setOpenEvent(ev)} />
            ))}
          </ul>
        </>
      )}
      {openEvent && <PlanItemEditor target={eventTarget(openEvent)} onClose={() => setOpenEvent(null)} />}

      {sel && (
        <div className="bulk-bar" role="toolbar" aria-label="Selected records">
          <span className="bulk-count" aria-live="polite">{flash || `${selected.length} selected`}</span>
          <button className="btn small primary" disabled={!selected.length} aria-haspopup="dialog" onClick={() => setBulk('menu')}>
            Bulk actions
          </button>
        </div>
      )}
      {bulk === 'menu' && (
        <Modal title={`${selected.length} selected`} onClose={() => setBulk(null)}>
          <ul className="menu-list action-sheet">
            {(
              [
                ['tag', '🏷️', 'Add tags', 'Tag every selected record'],
                ['untag', '🏷️', 'Remove tags', 'Take tags off every selected record'],
                ['edit', '✏️', 'Edit a field', 'Set one field on every record that has it'],
                ['delete', '🗑️', 'Delete', 'Remove the selected records'],
              ] as const
            ).map(([k, icon, label, hint]) => (
              <li key={k}>
                <button className={'menu-item' + (k === 'delete' ? ' danger' : '')} onClick={() => setBulk(k)}>
                  <span aria-hidden className="action-icon">
                    {icon}
                  </span>
                  <span className="action-text">
                    <span>{label}</span>
                    <span className="muted small">{hint}</span>
                  </span>
                  <span aria-hidden className="muted">
                    ›
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      )}
      {bulk === 'edit' && <BulkEdit selected={selected} onClose={() => setBulk(null)} onDone={(m) => (setBulk(null), setFlash(m))} />}
      {(bulk === 'tag' || bulk === 'untag') && (
        <BulkTag selected={selected} initialMode={bulk === 'tag' ? 'add' : 'remove'} onClose={() => setBulk(null)} onDone={(m) => (setBulk(null), setFlash(m))} />
      )}
      {bulk === 'delete' && (
        <BulkDelete selected={selected} onClose={() => setBulk(null)} onDone={(m) => (setBulk(null), setSel(new Set()), setFlash(m))} />
      )}

      {importing && <ImportContacts onClose={() => setImporting(false)} />}
      {creating && (
        <NewEntityModal defaultType={newDefaultType} onClose={() => setCreating(false)} onImport={() => (setCreating(false), setImporting(true))} />
      )}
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

function search(entities: Entity[], filter: ViewFilter, q: string, ctx: FilterCtx, tags: Tag[]) {
  const ql = q.trim().toLowerCase()
  const matching = sortEntities(
    entities.filter((e) => matchesFilter(e, filter, ctx)),
    filter.sort,
    ctx,
  )
  if (!ql) return matching.map((e) => ({ e, hit: '' }))
  const scored: { e: Entity; hit: string; score: number }[] = []
  const personName = new Map(entities.filter((e) => e.typeId === 'person').map((e) => [e.id, e.title]))
  for (const e of matching) {
    const t = e.title.toLowerCase()
    if (t.includes(ql)) {
      scored.push({ e, hit: '', score: t.startsWith(ql) ? 3 : 2 })
      continue
    }
    const fieldHit = Object.values(e.fields)
      .flatMap((v) => (Array.isArray(v) ? [...asList(v).map((x) => x.value), ...tagsOf(v, tags).map((t) => t.name)] : typeof v === 'string' ? [personName.get(v) ?? v] : []))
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

/** Events matching the filter and the search text (title first, then place, notes and kind). */
function searchEvents(events: CalEvent[], filter: ViewFilter, q: string, ctx: FilterCtx, kinds: EventKind[]) {
  const list = sortEvents(matchingEvents(events, filter, kinds, ctx), filter.sort, ctx.now)
  const ql = q.trim().toLowerCase()
  if (!ql) return list.map((ev) => ({ ev, hit: '' }))
  const scored: { ev: CalEvent; hit: string; score: number }[] = []
  for (const ev of list) {
    const t = ev.title.toLowerCase()
    if (t.includes(ql)) {
      scored.push({ ev, hit: '', score: t.startsWith(ql) ? 3 : 2 })
      continue
    }
    const kind = kinds.find((k) => k.id === ev.kind)?.name
    const other = [ev.location, ev.description, ev.outcomeNote, kind].find((v) => v && v.toLowerCase().includes(ql))
    if (other) scored.push({ ev, hit: other, score: 1 })
  }
  return scored.sort((a, b) => b.score - a.score)
}

function EventResultRow({ ev, hit, q, onOpen }: { ev: CalEvent; hit: string; q: string; onOpen: () => void }) {
  const types = useStore((s) => s.types)
  const entities = useStore((s) => s.entities)
  const kinds = useStore((s) => s.eventKinds)
  const kind = kinds.find((k) => k.id === ev.kind)
  const people = ev.entityIds.map((id) => entities.find((e) => e.id === id)).filter((e): e is Entity => !!e)
  const lead = people[0] ? lookOf(types, people[0]) : null
  const color = kind?.color ?? lead?.color ?? EVENTS_LOOK.color
  const start = new Date(ev.start)
  const when = ev.allDay ? format(start, 'EEE, MMM d, yyyy') : format(start, 'EEE, MMM d, yyyy · h:mm a')
  const sub = [when + (ev.repeat ? ' · repeats' : ''), people.map((p) => p.title).join(', ')].filter(Boolean).join(' · ')
  return (
    <li>
      <button type="button" className="result" style={{ '--c': color } as CSSProperties} onClick={onOpen}>
        <span className="result-icon">{kind?.icon ?? EVENTS_LOOK.icon}</span>
        <span className="result-main">
          <span className="result-title">
            {ev.title} <SpaceBadge record={ev} />
          </span>
          <span className="muted small">{hit ? `“…${snippet(hit, q)}…”` : sub}</span>
        </span>
      </button>
    </li>
  )
}

function ResultRow({
  e,
  hit,
  q,
  ctx,
  sort,
  selected,
  onToggle,
  onLongPress,
}: {
  e: Entity
  hit: string
  q: string
  ctx: FilterCtx
  sort?: string
  /** undefined when not selecting */
  selected?: boolean
  onToggle: () => void
  onLongPress: () => void
}) {
  const navigate = useNavigate()
  const press = useLongPress(onLongPress)
  const types = useStore((s) => s.types)
  const links = useStore((s) => s.links)
  const entities = useStore((s) => s.entities)
  const t = typeOf(types, e.typeId)
  const look = lookOf(types, e)
  const nLinks = linkedIds(links, e.id).length
  const last = ctx.lastContact.get(e.id)
  const next = ctx.nextEvent.get(e.id)

  const subtitle = () => {
    const parts: string[] = []
    if (isNote(e)) parts.push((e.fields.pinned ? '📌 ' : '') + format(noteAt(e), 'MMM d, yyyy · h:mm a'))
    for (const f of t.fields) {
      if (f.system || f.type === 'longtext' || f.type === 'tags') continue
      const v = e.fields[f.key]
      if (f.hidden || isBlankValue(v)) continue
      if (f.type === 'person') {
        const p = personOf(entities, v)
        if (p) parts.push(`${f.label}: ${p.title}`)
      } else
      parts.push(f.type === 'date' ? `${f.label}: ${format(new Date(String(v) + 'T12:00:00'), 'MMM d')}` : Array.isArray(v) ? listSummary(f.type, asList(v)) : String(v))
      if (parts.length >= 2) break
    }
    return parts.join(' · ')
  }

  const selecting = selected !== undefined
  const tagValues = t.fields.filter((f) => f.type === 'tags' && !f.hidden).flatMap((f) => asTagIds(e.fields[f.key]))

  return (
    <li>
      <Link
        to={`/entities/${e.id}`}
        className={'result' + (selected ? ' selected' : '')}
        style={{ '--c': look.color } as CSSProperties}
        role={selecting ? 'checkbox' : undefined}
        aria-checked={selecting ? selected : undefined}
        {...press.handlers}
        onClick={(ev) => {
          if (press.consume() || selecting) {
            ev.preventDefault()
            if (selecting && !press.justStarted()) onToggle()
          }
        }}
        onKeyDown={(ev) => {
          if (selecting && ev.key === ' ') {
            ev.preventDefault()
            onToggle()
          } else if (!selecting && ev.key === 'Enter' && ev.shiftKey) {
            ev.preventDefault()
            onLongPress()
          } else if (selecting && ev.key === 'Enter' && ev.metaKey) navigate(`/entities/${e.id}`)
        }}
      >
        {selecting && <span className={'sel-box' + (selected ? ' on' : '')} aria-hidden>{selected ? '✓' : ''}</span>}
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
          {tagValues.length > 0 && <TagList value={tagValues} small max={3} />}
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
      title="Views"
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
        Reorder views, show or hide their chips under the Library search, or edit them. Built-in views can be hidden but not deleted. The order is also used when adding people to events and tasks.
      </p>
      <ul className="chip-editor">
        {chips.map((c, i) => {
          const view = c.kind === 'view' ? views.find((v) => 'view:' + v.id === c.id) : undefined
          return (
            <li key={c.id} className={c.hidden ? 'hidden' : ''} style={{ '--c': c.color } as CSSProperties}>
              <span className="ce-icon">{c.kind === 'all' ? '✱' : c.icon}</span>
              <span className="ce-label">
                {c.label}
                <span className="muted small"> · {c.kind === 'view' ? 'view' : c.kind === 'system' ? 'built-in view' : 'everything'}</span>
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

/** First entry of a list field, readable: "555-0142", or "💍 Wedding anniversary Dec 8" for dates. */
function listSummary(type: string, v: { label: string; value: string }[]): string {
  const x = v.find((e) => e.value.trim())
  if (!x) return ''
  if (type !== 'dates') return x.value
  const d = new Date(x.value.slice(0, 10) + 'T12:00:00')
  return `${x.label} ${isNaN(d.getTime()) ? x.value : format(d, 'MMM d')}`.trim()
}

/**
 * Press and hold (touch, pen or mouse) to start selecting. A moving finger is a scroll, not a press.
 * Right-click / the long-press context menu does the same. `consume()` tells the click that follows a
 * long press to do nothing; `justStarted()` stops that same press from toggling the row back off.
 */
function useLongPress(onLongPress: () => void, ms = 450) {
  const timer = useRef(0)
  const start = useRef<{ x: number; y: number } | null>(null)
  const fired = useRef(false)
  const firedAt = useRef(0)
  const fire = () => {
    fired.current = true
    firedAt.current = Date.now()
    navigator.vibrate?.(12)
    onLongPress()
  }
  const cancel = () => {
    clearTimeout(timer.current)
    start.current = null
  }
  return {
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        if (e.button !== 0) return
        fired.current = false
        start.current = { x: e.clientX, y: e.clientY }
        clearTimeout(timer.current)
        timer.current = window.setTimeout(fire, ms)
      },
      onPointerMove: (e: React.PointerEvent) => {
        if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 8) cancel()
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault()
        cancel()
        if (Date.now() - firedAt.current > 800) fire()
      },
    },
    consume: () => {
      const f = fired.current
      fired.current = false
      return f
    },
    justStarted: () => Date.now() - firedAt.current < 800,
  }
}
