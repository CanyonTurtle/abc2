import { useId } from 'react'
import { asList, entryHref } from '../lib/fields'
import type { FieldDef, ListEntry } from '../types'

const DEFAULT_LABELS: Record<string, string[]> = {
  phones: ['mobile', 'home', 'work', 'other'],
  emails: ['personal', 'work', 'other'],
  list: [],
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
  const kind = def.type === 'phones' ? 'tel' : def.type === 'emails' ? 'email' : 'text'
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
            className="li-value"
            type={kind}
            inputMode={kind === 'tel' ? 'tel' : undefined}
            value={x.value}
            placeholder={kind === 'tel' ? 'Number' : kind === 'email' ? 'Email' : 'Value'}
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
export function ReachButtons({ fields, defs }: { fields: Record<string, unknown>; defs: FieldDef[] }) {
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
          <a className="btn small" href={`tel:${tel}`}>
            📞 Call{phone.label ? <span className="muted"> · {phone.label}</span> : null}
          </a>
          <a className="btn small" href={`sms:${tel}`}>
            💬 Text
          </a>
        </>
      )}
      {email && (
        <a className="btn small" href={`mailto:${email.value.trim()}`}>
          ✉️ Email{email.label ? <span className="muted"> · {email.label}</span> : null}
        </a>
      )}
    </div>
  )
}
