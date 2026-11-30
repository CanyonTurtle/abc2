import { useId } from 'react'
import { startReach, type Channel } from '../lib/reach'
import { asList, entryHref, NO_YEAR } from '../lib/fields'
import type { FieldDef, ListEntry } from '../types'

const DEFAULT_LABELS: Record<string, string[]> = {
  phones: ['mobile', 'home', 'work', 'other'],
  emails: ['personal', 'work', 'other'],
  list: [],
  dates: ['💍 Anniversary', '✨ First met', '🏡 Moved in', '🎓 Graduation', '🕯️ Remembrance'],
}

/**
 * Edit an ordered, labeled list (phones, emails, handles…). The first entry is the preferred one:
 * it's what Call / Text / Email use, so "↑" makes an entry preferred.
 */
export function ListInput({ def, value, onChange }: { def: FieldDef; value: unknown; onChange: (v: ListEntry[]) => void }) {
  const items = asList(value as ListEntry[])
  const listId = useId()
  const labels = def.labels ?? DEFAULT_LABELS[def.type] ?? []
  const set = (next: ListEntry[]) => onChange(next)
  const patch = (i: number, p: Partial<ListEntry>) => set(items.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const kind = def.type === 'phones' ? 'tel' : def.type === 'emails' ? 'email' : def.type === 'dates' ? 'date' : 'text'
  return (
    <div className="list-input">
      <datalist id={listId}>
        {labels.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
      {items.map((x, i) => (
        <div key={i} className="li-row">
          <input
            className="li-label"
            list={listId}
            value={x.label}
            placeholder="label"
            aria-label={`${def.label} ${i + 1} label`}
            onChange={(e) => patch(i, { label: e.target.value })}
          />
          <input
            type={kind}
            inputMode={kind === 'tel' ? 'tel' : undefined}
            value={x.value}
            placeholder={kind === 'tel' ? 'Number' : kind === 'email' ? 'Email' : 'Value'}
            className={'li-value' + (kind === 'date' ? ' li-date' : '')}
            aria-label={`${def.label} ${i + 1}`}
            onChange={(e) => patch(i, { value: e.target.value })}
          />
          {i > 0 ? (
            <button
              type="button"
              className="icon-btn"
              title="Make preferred"
              aria-label="Make preferred"
              onClick={() => set([x, ...items.filter((_, j) => j !== i)])}
            >
              ↑
            </button>
          ) : (
            <span className="li-pref" title="Preferred">
              ★
            </span>
          )}
          <button type="button" className="icon-btn" aria-label="Remove" onClick={() => set(items.filter((_, j) => j !== i))}>
            ✕
          </button>
        </div>
      ))}
      <button
        type="button"
        className="link-btn small"
        onClick={() => set([...items, { label: items.length ? (labels[1] ?? labels[0] ?? '') : (labels[0] ?? ''), value: '' }])}
      >
        ＋ Add {def.label.toLowerCase()}
      </button>
    </div>
  )
}

export function ListDisplay({ def, value }: { def: FieldDef; value: unknown }) {
  const items = asList(value as ListEntry[]).filter((x) => x.value.trim())
  return (
    <ul className="list-display">
      {items.map((x, i) => {
        if (def.type === 'dates') return <DateEntry key={i} label={x.label} value={x.value} />
        const href = entryHref(def.type, x.value)
        return (
          <li key={i}>
            {x.label && <span className="muted small">{x.label}</span>}
            {href ? (
              <a href={href} target={href.startsWith('http') ? '_blank' : undefined} rel="noreferrer">
                {x.value}
              </a>
            ) : (
              <span>{x.value}</span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** Call / Text / Email using each list's preferred (first) entry. */
/** Call / Text / Email for a record's first phone and email; tapping one asks afterwards whether you reached them. */
export function ReachButtons({ fields, defs, entityId }: { fields: Record<string, unknown>; defs: FieldDef[]; entityId?: string }) {
  const tap = (channel: Channel) => () => entityId && startReach(entityId, channel)
  const first = (type: string) => {
    for (const d of defs) if (d.type === type && !d.hidden) {
      const x = asList(fields[d.key] as ListEntry[]).find((e) => e.value.trim())
      if (x) return x
    }
    return null
  }
  const phone = first('phones')
  const email = first('emails')
  if (!phone && !email) return null
  const tel = phone && entryHref('phones', phone.value)!.slice(4)
  return (
    <div className="reach">
      {phone && (
        <>
          <a className="btn small" href={`tel:${tel}`} onClick={tap('call')}>
            📞 Call{phone.label ? <span className="muted"> · {phone.label}</span> : null}
          </a>
          <a className="btn small" href={`sms:${tel}`} onClick={tap('text')}>
            💬 Text
          </a>
        </>
      )}
      {email && (
        <a className="btn small" href={`mailto:${email.value.trim()}`} onClick={tap('email')}>
          ✉️ Email{email.label ? <span className="muted"> · {email.label}</span> : null}
        </a>
      )}
    </div>
  )
}

/** "💍 Wedding anniversary · Jun 20, 2015 · 11 years (in 3 weeks)" */
function DateEntry({ label, value }: { label: string; value: string }) {
  if (!/^\d{4}-\d{2}-\d{2}/.test(value)) return <li>{label}</li>
  const d = new Date(value.slice(0, 10) + 'T12:00:00')
  const noYear = value.startsWith(NO_YEAR)
  const today = new Date()
  let next = new Date(today.getFullYear(), d.getMonth(), d.getDate())
  if (next < new Date(today.getFullYear(), today.getMonth(), today.getDate())) next = new Date(today.getFullYear() + 1, d.getMonth(), d.getDate())
  const years = noYear ? 0 : next.getFullYear() - d.getFullYear()
  const days = Math.round((next.getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 864e5)
  return (
    <li>
      <span className="muted small">{label}</span>
      <span>
        {d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(noYear ? {} : { year: 'numeric' }) })}
        {days <= 30 && <span className="muted small"> · {days === 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`}{years > 0 ? ` (${years} years)` : ''}</span>}
      </span>
    </li>
  )
}
