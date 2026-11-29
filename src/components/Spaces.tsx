import { useEffect, useState, type CSSProperties } from 'react'
import { spaceOf, useStore } from '../store'
import type { Space } from '../types'

/**
 * The common case: one Google account you share (say, with your spouse) and one of your own. Then
 * every record is just "ours" or "mine", and pickers and badges say so.
 */
export function pairOf(spaces: Space[]): { shared: Space; mine: Space } | null {
  const google = spaces.filter((x) => x.kind === 'google')
  if (google.length !== 2) return null
  const shared = google.filter((x) => x.shared)
  if (shared.length !== 1) return null
  return { shared: shared[0], mine: google.find((x) => !x.shared)! }
}

/**
 * Pick which space a record lives in. Renders nothing while there's only one space; "Shared / Just me"
 * for a shared + personal pair. `remember`: for new records, the choice becomes the default for the
 * next one (whatever you used last). "This device only" isn't offered once an account exists.
 */
export function SpacePicker({
  value,
  onChange,
  label = 'Space',
  compact,
  remember,
}: {
  value: string
  onChange: (id: string) => void
  label?: string
  compact?: boolean
  remember?: boolean
}) {
  const spaces = useStore((s) => s.spaces)
  const setDefaultSpace = useStore((s) => s.setDefaultSpace)
  const pair = pairOf(spaces)
  const pick = (id: string) => {
    onChange(id)
    if (remember) setDefaultSpace(id)
  }
  // a new record in the pair setup never lands on "this device only" by accident
  useEffect(() => {
    if (pair && remember && value !== pair.shared.id && value !== pair.mine.id) pick(pair.shared.id)
  }) // eslint-disable-line react-hooks/exhaustive-deps
  if (spaces.length < 2) return null
  if (pair) {
    return (
      <div className={'seg space-toggle' + (compact ? ' compact' : '')} role="radiogroup" aria-label={label}>
        {(
          [
            [pair.shared, '👥', 'Shared'],
            [pair.mine, '🔒', 'Just me'],
          ] as const
        ).map(([sp, icon, name]) => (
          <button
            key={sp.id}
            type="button"
            role="radio"
            aria-checked={value === sp.id}
            className={value === sp.id ? 'sel' : ''}
            title={`${sp.name}${sp.email ? ` (${sp.email})` : ''}`}
            onClick={() => pick(sp.id)}
          >
            <span aria-hidden>{icon}</span>
            {!compact && ` ${name}`}
          </button>
        ))}
      </div>
    )
  }
  const hasAccount = spaces.some((x) => x.kind === 'google')
  const options = spaces.filter((x) => x.kind !== 'local' || !hasAccount || x.id === value)
  const cur = spaces.find((x) => x.id === value) ?? options[0]
  return (
    <label className={'space-picker' + (compact ? ' compact' : '')} style={{ '--c': cur.color } as CSSProperties} title={`${label}: ${cur.name}`}>
      <span aria-hidden>{cur.icon}</span>
      {!compact && <span className="space-picker-name">{cur.name}</span>}
      <span aria-hidden className="caret">▾</span>
      <select aria-label={label} value={cur.id} onChange={(e) => pick(e.target.value)}>
        {options.map((x) => (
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
  // shared + personal: shared is the norm, so only private (and device-only) records are marked
  const pair = pairOf(spaces)
  if (pair) {
    if (id === pair.mine.id) return <span className="space-badge private" title={`Just me (${pair.mine.name})`}>🔒</span>
    if (id === pair.shared.id) return null
  }
  if (hideDefault && id === def) return null
  const sp = spaces.find((x) => x.id === id)
  if (!sp) return null
  return (
    <span className="space-badge" style={{ '--c': sp.color } as CSSProperties} title={`In ${sp.name}${sp.shared ? ' (shared)' : ''}`}>
      {sp.icon}
    </span>
  )
}

const DISMISS_KEY = 'casebook-device-only-dismissed'

/**
 * Records that only live on this device once an account exists are usually a mistake (they never
 * sync): offer, once, to move them.
 */
export function DeviceOnlyPrompt() {
  const s = useStore()
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1'
    } catch {
      return false
    }
  })
  const google = s.spaces.filter((x) => x.kind === 'google')
  const local = (r: { space?: string; batch?: string }) => spaceOf(r) === 'local' && r.batch !== 'demo'
  const n = s.entities.filter(local).length + s.events.filter(local).length + s.notes.filter(local).length
  if (dismissed || !google.length || !n) return null
  const pair = pairOf(s.spaces)
  const targets = pair ? [[pair.shared, '👥 Shared'], [pair.mine, '🔒 Just me']] as const : google.map((g) => [g, `${g.icon} ${g.name}`] as const)
  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, '1')
    } catch {
      /* ignore */
    }
    setDismissed(true)
  }
  return (
    <div className="card device-only">
      <span>
        📱 <b>{n} record{n === 1 ? '' : 's'}</b> only live on this device, so they don’t sync. Move them to:
      </span>
      <div className="row wrap">
        {targets.map(([sp, label]) => (
          <button key={sp.id} className="btn small" onClick={() => s.adoptLocalRecords(sp.id)}>
            {label}
          </button>
        ))}
        <button className="btn small ghost" onClick={dismiss}>
          Not now
        </button>
      </div>
    </div>
  )
}
