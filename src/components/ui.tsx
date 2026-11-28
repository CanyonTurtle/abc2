import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { Link as RouterLink } from 'react-router-dom'
import { lookOf, typeOf, useStore } from '../store'
import type { Entity, FieldDef, FieldValue } from '../types'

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
      <span className="chip-icon">{look.icon}</span>
      <span className={'chip-label' + (entity.typeId === 'task' && entity.fields.done ? ' done' : '')}>
        {entity.title}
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

/** Search-as-you-type picker for linking entities, with inline "create" */
export function EntityPicker({
  onPick,
  exclude = [],
  placeholder = 'Link a person, project, goal…',
  typeFilter,
  autoFocus,
}: {
  onPick: (id: string) => void
  exclude?: string[]
  placeholder?: string
  typeFilter?: string
  autoFocus?: boolean
}) {
  const entities = useStore((s) => s.entities)
  const types = useStore((s) => s.types)
  const createEntity = useStore((s) => s.createEntity)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const ref = useRef<HTMLDivElement>(null)

  const results = useMemo(() => {
    const ql = q.trim().toLowerCase()
    const ex = new Set(exclude)
    return entities
      .filter((e) => !ex.has(e.id) && !e.archived && (!typeFilter || e.typeId === typeFilter))
      .filter((e) => !ql || e.title.toLowerCase().includes(ql))
      .sort((a, b) => {
        const as = a.title.toLowerCase().startsWith(ql) ? 0 : 1
        const bs = b.title.toLowerCase().startsWith(ql) ? 0 : 1
        return as - bs || b.updatedAt.localeCompare(a.updatedAt)
      })
      .slice(0, 8)
  }, [entities, q, exclude, typeFilter])

  const createTypes = q.trim()
    ? types.filter((t) => !typeFilter || t.id === typeFilter)
    : []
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
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const choose = (i: number) => {
    options[i]?.run()
    setQ('')
    setHi(0)
    setOpen(false)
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
      {open && options.length > 0 && (
        <ul className="picker-menu">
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
        </ul>
      )}
    </div>
  )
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
  const v = value ?? ''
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
    case 'date':
      return <>{new Date(String(value) + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</>
    default:
      return <span className="pre">{String(value)}</span>
  }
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
        <span aria-hidden>📅</span>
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
