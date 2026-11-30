import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { Link as RouterLink } from 'react-router-dom'
import { CalendarIcon } from './Icons'
import { EVENTS, buildCtx, emptyFilter, matchesFilter, sortEntities } from '../lib/views'
import { isBlankValue, isListType, NO_YEAR } from '../lib/fields'
import { ListDisplay, ListInput } from './ListField'
import { TagInput, TagList } from './Tags'
import { chipList, lookOf, typeOf, useStore } from '../store'
import { isNote, noteLine } from '../lib/notes'
import type { Entity, FieldDef, FieldValue, SavedView, ViewFilter } from '../types'

export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  title: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
}) {
  const bodyRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  useEffect(() => {
    document.documentElement.classList.add('modal-open')
    // When a field gains focus the keyboard animates in and the sheet shrinks;
    // once the viewport settles, scroll that field into the visible part of the sheet.
    const body = bodyRef.current
    const vv = window.visualViewport
    let timer = 0
    const reveal = () => {
      const el = document.activeElement as HTMLElement | null
      if (!el || !body?.contains(el) || !el.matches('input, textarea, select')) return
      clearTimeout(timer)
      timer = window.setTimeout(() => el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60)
    }
    body?.addEventListener('focusin', reveal)
    vv?.addEventListener('resize', reveal)
    return () => {
      document.documentElement.classList.remove('modal-open')
      body?.removeEventListener('focusin', reveal)
      vv?.removeEventListener('resize', reveal)
      clearTimeout(timer)
    }
  }, [])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-modal="true">
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="modal-body" ref={bodyRef}>
          {children}
        </div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

export function TypeBadge({ typeId }: { typeId: string }) {
  const types = useStore((s) => s.types)
  const t = typeOf(types, typeId)
  return (
    <span className="type-badge" style={{ '--c': t.color } as CSSProperties}>
      {t.icon} {t.name}
    </span>
  )
}

export function EntityChip({
  entity,
  onRemove,
  noLink,
}: {
  entity: Entity
  onRemove?: () => void
  noLink?: boolean
}) {
  const types = useStore((s) => s.types)
  const look = lookOf(types, entity)
  const style = { '--c': look.color } as CSSProperties
  const body = (
    <>
      {look.icon && <span className="chip-icon">{look.icon}</span>}
      <span className={'chip-label' + (entity.typeId === 'task' && entity.fields.done ? ' done' : '')}>
        {isNote(entity) ? noteLine(entity) : entity.title}
      </span>
    </>
  )
  return (
    <span className="chip" style={style}>
      {noLink ? <span>{body}</span> : <RouterLink to={`/entities/${entity.id}`}>{body}</RouterLink>}
      {onRemove && (
        <button className="chip-x" onClick={onRemove} aria-label={`Unlink ${entity.title}`}>
          ✕
        </button>
      )}
    </span>
  )
}

/**
 * Search-as-you-type picker for linking entities, with inline "create".
 * A row of chips (your saved views and types, in chip-bar order) narrows the list,
 * so you can browse e.g. "Friends & family" and tag several people quickly.
 */
export function EntityPicker({
  onPick,
  exclude = [],
  placeholder = 'Link a person, project, goal…',
  typeFilter,
  autoFocus,
  noCreate,
}: {
  onPick: (id: string) => void
  exclude?: string[]
  placeholder?: string
  typeFilter?: string
  autoFocus?: boolean
  noCreate?: boolean
}) {
  const entities = useStore((s) => s.entities)
  const types = useStore((s) => s.types)
  const views = useStore((s) => s.views)
  const chipOrder = useStore((s) => s.chipOrder)
  const hiddenChips = useStore((s) => s.hiddenChips)
  const links = useStore((s) => s.links)
  const events = useStore((s) => s.events)
  const createEntity = useStore((s) => s.createEntity)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const [chip, setChip] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  // inside a phone sheet the menu sits in the sheet's scroll area: bring it into view
  useEffect(() => {
    if (!open) return
    const t = window.setTimeout(() => menuRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 80)
    return () => clearTimeout(t)
  }, [open])

  const chips = useMemo(
    () => (typeFilter ? [] : chipList({ types, views, chipOrder, hiddenChips }).filter((c) => c.kind !== 'all' && !c.hidden && c.id !== 'type:task' && c.id !== 'type:note' && c.id !== 'type:' + EVENTS)),
    [types, views, chipOrder, hiddenChips, typeFilter],
  )
  const eventKinds = useStore((st) => st.eventKinds)
  const ctx = useMemo(() => buildCtx({ types, links, entities, events, eventKinds }), [types, links, entities, events, eventKinds])

  const results = useMemo(() => {
    const ql = q.trim().toLowerCase()
    const ex = new Set(exclude)
    const filter = chip ? chipFilter(chip, views) : null
    // notes are written where they belong, not picked as something to link
    let list = entities.filter((e) => !ex.has(e.id) && !e.archived && (typeFilter ? e.typeId === typeFilter : !isNote(e)))
    if (filter) list = sortEntities(list.filter((e) => matchesFilter(e, filter, ctx)), filter.sort, ctx)
    list = list.filter((e) => !ql || e.title.toLowerCase().includes(ql))
    if (!filter)
      list.sort((a, b) => {
        const as = a.title.toLowerCase().startsWith(ql) ? 0 : 1
        const bs = b.title.toLowerCase().startsWith(ql) ? 0 : 1
        return as - bs || b.updatedAt.localeCompare(a.updatedAt)
      })
    return list.slice(0, filter ? 50 : 8)
  }, [entities, q, exclude, typeFilter, chip, views, ctx])

  const createTypes = q.trim() && !noCreate ? types.filter((t) => !typeFilter || t.id === typeFilter) : []
  // when browsing a type chip, offer creating that type first
  const chipType = chip?.startsWith('type:') ? chip.slice(5) : null
  if (chipType) createTypes.sort((a, b) => (a.id === chipType ? -1 : b.id === chipType ? 1 : 0))
  const options: { key: string; label: ReactNode; run: () => void }[] = [
    ...results.map((e) => ({
      key: e.id,
      label: (
        <>
          <span>{lookOf(types, e).icon}</span> {e.title}
          <span className="muted small"> · {typeOf(types, e.typeId).name}</span>
        </>
      ),
      run: () => onPick(e.id),
    })),
    ...createTypes.map((t) => ({
      key: 'new-' + t.id,
      label: (
        <>
          <span>＋</span> Create {t.name.toLowerCase()} “{q.trim()}”
        </>
      ),
      run: () => onPick(createEntity(t.id, q.trim(), t.id === 'task' ? { done: false } : {}).id),
    })),
  ]

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      // composedPath() is captured at dispatch, so a click on an option that has just been
      // picked (and removed from the list) still counts as inside the picker
      if (ref.current && !e.composedPath().includes(ref.current)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const choose = (i: number) => {
    options[i]?.run()
    setQ('')
    setHi(0)
    // browsing a view: stay open so several records can be tagged in a row
    if (!chip) setOpen(false)
  }

  return (
    <div className="picker" ref={ref}>
      <input
        value={q}
        autoFocus={autoFocus}
        placeholder={placeholder}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value)
          setOpen(true)
          setHi(0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setHi((h) => Math.min(h + 1, options.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setHi((h) => Math.max(h - 1, 0))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            choose(hi)
          } else if (e.key === 'Escape') {
            setOpen(false)
          }
        }}
      />
      {open && (options.length > 0 || chips.length > 0) && (
        <div className="picker-menu" ref={menuRef}>
          {chips.length > 0 && (
            <div className="picker-chips" role="toolbar" aria-label="Narrow by view">
              <button type="button" className={'fchip' + (!chip ? ' sel' : '')} onMouseDown={(e) => e.preventDefault()} onClick={() => { setChip(null); setHi(0) }}>
                All
              </button>
              {chips.map((c) => (
                <button
                  type="button"
                  key={c.id}
                  className={'fchip' + (chip === c.id ? ' sel' : '')}
                  style={{ '--c': c.color } as CSSProperties}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setChip(chip === c.id ? null : c.id)
                    setHi(0)
                  }}
                >
                  {c.icon} {c.label}
                </button>
              ))}
            </div>
          )}
          <ul>
            {options.map((o, i) => (
              <li
                key={o.key}
                className={i === hi ? 'hi' : ''}
                onMouseEnter={() => setHi(i)}
                onMouseDown={(e) => {
                  e.preventDefault()
                  choose(i)
                }}
              >
                {o.label}
              </li>
            ))}
            {options.length === 0 && <li className="muted small picker-empty">Nothing here{q ? ` matching “${q}”` : ''}.</li>}
          </ul>
        </div>
      )}
    </div>
  )
}

/** The filter a chip stands for. */
export function chipFilter(chipId: string, views: SavedView[]): ViewFilter {
  if (chipId.startsWith('type:')) return emptyFilter([chipId.slice(5)])
  if (chipId.startsWith('view:')) return views.find((v) => 'view:' + v.id === chipId)?.filter ?? emptyFilter()
  return emptyFilter()
}

export function FieldInput({
  def,
  value,
  onChange,
}: {
  def: FieldDef
  value: FieldValue
  onChange: (v: FieldValue) => void
}) {
  if (def.type === 'tags') return <TagInput value={value} onChange={onChange} label={def.label} />
  if (isListType(def.type)) return <ListInput def={def} value={value} onChange={onChange} />
  if (def.type === 'person') return <PersonSelect value={typeof value === 'string' ? value : ''} onChange={(id) => onChange(id || null)} label={def.label} />
  const v = Array.isArray(value) ? '' : (value ?? '')
  switch (def.type) {
    case 'longtext':
      return <textarea rows={3} value={String(v)} onChange={(e) => onChange(e.target.value)} />
    case 'number':
      return (
        <input
          type="number"
          value={v === '' ? '' : Number(v)}
          onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        />
      )
    case 'date':
      return <input type="date" value={String(v)} onChange={(e) => onChange(e.target.value || null)} />
    case 'checkbox':
      return <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />
    case 'select':
      return (
        <select value={String(v)} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">—</option>
          {(def.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      )
    default:
      return (
        <input
          type={def.type === 'email' ? 'email' : def.type === 'url' ? 'url' : def.type === 'phone' ? 'tel' : 'text'}
          value={String(v)}
          onChange={(e) => onChange(e.target.value)}
        />
      )
  }
}

export function FieldDisplay({ def, value }: { def: FieldDef; value: FieldValue }) {
  if (value === null || value === undefined || value === '') return <span className="muted">—</span>
  if (def.type === 'tags') return isBlankValue(value) ? <span className="muted">—</span> : <TagList value={value} />
  if (isListType(def.type) || Array.isArray(value)) return <ListDisplay def={def} value={value} />
  if (def.type === 'person') return <PersonDisplay id={String(value)} />
  switch (def.type) {
    case 'checkbox':
      return <>{value ? 'Yes' : 'No'}</>
    case 'url':
      return (
        <a href={String(value)} target="_blank" rel="noreferrer">
          {String(value)}
        </a>
      )
    case 'email':
      return <a href={`mailto:${value}`}>{String(value)}</a>
    case 'phone':
      return <a href={`tel:${value}`}>{String(value)}</a>
    case 'date': {
      // birthdays imported without a year use 1604
      const noYear = String(value).startsWith(NO_YEAR + '-')
      return <>{new Date(String(value) + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(noYear ? {} : { year: 'numeric' }) })}</>
    }
    default:
      return <span className="pre">{String(value)}</span>
  }
}

/** Pick one person (or nobody): everyone in People, A → Z. */
export function PersonSelect({ value, onChange, label, none = '—' }: { value: string; onChange: (id: string) => void; label: string; none?: string }) {
  const entities = useStore((s) => s.entities)
  const people = useMemo(
    () => entities.filter((e) => e.typeId === 'person' && (!e.archived || e.id === value)).sort((a, b) => a.title.localeCompare(b.title)),
    [entities, value],
  )
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{none}</option>
      {people.map((p) => (
        <option key={p.id} value={p.id}>
          {p.icon ? `${p.icon} ${p.title}` : p.title}
        </option>
      ))}
    </select>
  )
}

function PersonDisplay({ id }: { id: string }) {
  const p = useStore((s) => s.entities.find((e) => e.id === id))
  return p ? <EntityChip entity={p} /> : <span className="muted">(removed)</span>
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}

/** A compact button that opens the native date picker; shows the chosen date or a placeholder. */
export function DateButton({
  value,
  onChange,
  placeholder = 'Date',
  label,
  clearable,
  className = '',
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  label: string
  clearable?: boolean
  className?: string
}) {
  const text = value
    ? new Date(value + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : placeholder
  return (
    <span className={'date-btn-wrap ' + className}>
      <label className={'date-btn btn' + (value ? ' has-value' : '')} title={label}>
        <CalendarIcon />
        <span className="date-btn-text">{text}</span>
        <input type="date" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
      </label>
      {clearable && value && (
        <button type="button" className="icon-btn date-clear" aria-label={`Clear ${label.toLowerCase()}`} onClick={() => onChange('')}>
          ✕
        </button>
      )}
    </span>
  )
}
