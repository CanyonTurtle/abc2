import type { FieldDef, FieldType } from '../types'

const FIELD_TYPES: { v: FieldType; label: string }[] = [
  { v: 'text', label: 'Short text' },
  { v: 'longtext', label: 'Long text' },
  { v: 'number', label: 'Number' },
  { v: 'date', label: 'Date' },
  { v: 'select', label: 'Choice' },
  { v: 'checkbox', label: 'Checkbox' },
  { v: 'phone', label: 'Phone' },
  { v: 'email', label: 'Email' },
  { v: 'url', label: 'Link' },
  { v: 'list', label: 'Labeled list' },
  { v: 'phones', label: 'Phone numbers (list)' },
  { v: 'emails', label: 'Emails (list)' },
  { v: 'dates', label: 'Dates (yearly)' },
  { v: 'tags', label: 'Tags' },
  { v: 'person', label: 'Person' },
]
const typeLabel = (v: FieldType) => FIELD_TYPES.find((x) => x.v === v)?.label ?? v

/** Edit a list of fields: 🔒 core fields can only be shown/hidden and reordered; your own are fully editable. */
export function FieldsEditor({ fields, onChange }: { fields: FieldDef[]; onChange: (f: FieldDef[]) => void }) {
  const setField = (i: number, patch: Partial<FieldDef>) => onChange(fields.map((f, j) => (j === i ? { ...f, ...patch } : f)))
  const move = (i: number, d: number) => {
    const f = [...fields]
    const j = i + d
    if (j < 0 || j >= f.length) return
    ;[f[i], f[j]] = [f[j], f[i]]
    onChange(f)
  }
  return (
    <div className="field-editor">
      {fields.map((f, i) =>
        f.system ? null : f.core ? (
          <div key={i} className={'fe-row core' + (f.hidden ? ' is-hidden' : '')}>
            <span className="fe-core">
              <span>
                🔒 <b>{f.label}</b> <span className="muted small">· {typeLabel(f.type)}</span>
              </span>
              {f.hint && <span className="muted small">{f.hint}</span>}
            </span>
            <span className="fe-actions">
              <label className="check small" title="Hidden fields keep their data but don't show on records">
                <input type="checkbox" checked={!f.hidden} onChange={(e) => setField(i, { hidden: !e.target.checked })} />
                Show
              </label>
              <button type="button" className="icon-btn" onClick={() => move(i, -1)} aria-label="Move up">
                ↑
              </button>
              <button type="button" className="icon-btn" onClick={() => move(i, 1)} aria-label="Move down">
                ↓
              </button>
            </span>
          </div>
        ) : (
          <div key={i} className="fe-row">
            <input
              placeholder="Field label"
              value={f.label}
              onChange={(e) => setField(i, { label: e.target.value })}
            />
            <select value={f.type} onChange={(e) => setField(i, { type: e.target.value as FieldType })}>
              {FIELD_TYPES.map((ft) => (
                <option key={ft.v} value={ft.v}>
                  {ft.label}
                </option>
              ))}
            </select>
            {f.type === 'select' && (
              <input
                placeholder="Options, comma separated"
                value={(f.options ?? []).join(',')}
                onChange={(e) => setField(i, { options: e.target.value.split(',') })}
              />
            )}
            <span className="fe-actions">
              <button type="button" className="icon-btn" onClick={() => move(i, -1)} aria-label="Move up">
                ↑
              </button>
              <button type="button" className="icon-btn" onClick={() => move(i, 1)} aria-label="Move down">
                ↓
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => onChange(fields.filter((_, j) => j !== i))}
                aria-label="Remove field"
              >
                ✕
              </button>
            </span>
          </div>
        ),
      )}
      <button
        type="button"
        className="btn small"
        onClick={() => onChange([...fields, { key: '', label: '', type: 'text' }])}
      >
        ＋ Add field
      </button>
    </div>
  )
}

/** Drop unnamed fields, give new ones keys and tidy choice options. */
export function finalizeFields(fields: FieldDef[]): FieldDef[] {
  const taken = fields.map((f) => f.key).filter(Boolean)
  return fields
    .filter((f) => f.core || f.system || f.label.trim())
    .map((f) => {
      if (f.key) return { ...f, options: f.type === 'select' ? (f.options ?? []).map((o) => o.trim()).filter(Boolean) : undefined }
      const key = uniqueKey(slug(f.label), taken)
      taken.push(key)
      return { ...f, key, label: f.label.trim(), options: f.type === 'select' ? (f.options ?? []).map((o) => o.trim()).filter(Boolean) : undefined }
    })
}

/** A key for a new field that doesn't collide with existing ones (or with ones older versions used). */
function uniqueKey(base: string, taken: string[]) {
  const used = new Set([...taken, 'phone', 'email'])
  let k = base || 'field'
  for (let n = 2; used.has(k); n++) k = `${base}${n}`
  return k
}

function slug(s: string) {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '') || 'field'
  ) + '_' + Math.random().toString(36).slice(2, 6)
}
