import { type CSSProperties } from 'react'
import { spaceOf, useStore } from '../store'

/** Pick which space a record lives in. Renders nothing while there's only one space. */
export function SpacePicker({
  value,
  onChange,
  label = 'Space',
  compact,
}: {
  value: string
  onChange: (id: string) => void
  label?: string
  compact?: boolean
}) {
  const spaces = useStore((s) => s.spaces)
  if (spaces.length < 2) return null
  const cur = spaces.find((x) => x.id === value) ?? spaces[0]
  return (
    <label className={'space-picker' + (compact ? ' compact' : '')} style={{ '--c': cur.color } as CSSProperties} title={`${label}: ${cur.name}`}>
      <span aria-hidden>{cur.icon}</span>
      {!compact && <span className="space-picker-name">{cur.name}</span>}
      <span aria-hidden className="caret">▾</span>
      <select aria-label={label} value={cur.id} onChange={(e) => onChange(e.target.value)}>
        {spaces.map((x) => (
          <option key={x.id} value={x.id}>
            {x.icon} {x.name}
            {x.shared ? ' (shared)' : ''}
          </option>
        ))}
      </select>
    </label>
  )
}

/** Small marker of a record's space (only when there's more than one space). */
export function SpaceBadge({ record, hideDefault }: { record: { space?: string }; hideDefault?: boolean }) {
  const spaces = useStore((s) => s.spaces)
  const def = useStore((s) => s.defaultSpace)
  if (spaces.length < 2) return null
  const id = spaceOf(record)
  if (hideDefault && id === def) return null
  const sp = spaces.find((x) => x.id === id)
  if (!sp) return null
  return (
    <span className="space-badge" style={{ '--c': sp.color } as CSSProperties} title={`In ${sp.name}${sp.shared ? ' (shared)' : ''}`}>
      {sp.icon}
    </span>
  )
}
