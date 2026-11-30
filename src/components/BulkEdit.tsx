import { format } from 'date-fns'
import { useMemo, useState } from 'react'
import { asTagIds, fieldText, isBlankValue, tagsOf, tagLabel } from '../lib/fields'
import { linkedIds, spaceOf, typeOf, useStore } from '../store'
import { isNote } from '../lib/notes'
import type { Entity, EntityType, FieldDef, FieldValue } from '../types'
import { SpacePicker } from './Spaces'
import { TagInput } from './Tags'
import { FieldInput, Modal } from './ui'

/** A field you can set on the selection: the same key and type, wherever the selected types have it. */
interface BulkField {
  id: string
  def: FieldDef
  /** the selected types that have it */
  owners: EntityType[]
  space?: boolean
}

type Mode = 'set' | 'clear' | 'add' | 'remove'

const SPACE_DEF: FieldDef = { key: '_space', label: 'Space', type: 'text' }

/** The covering set of fields across the selected records' types. */
function coveringFields(selected: Entity[], types: EntityType[], withSpace: boolean): BulkField[] {
  const out = new Map<string, BulkField>()
  const typeIds = [...new Set(selected.map((e) => e.typeId))]
  for (const tid of typeIds) {
    const t = typeOf(types, tid)
    for (const f of t.fields) {
      // tasks' done box is managed by the app but is the obvious thing to change in bulk
      if (f.hidden || (f.system && !(tid === 'task' && f.key === 'done'))) continue
      const id = `${f.key}:${f.type}`
      const cur = out.get(id)
      if (!cur) {
        out.set(id, { id, def: { ...f }, owners: [t] })
        continue
      }
      cur.owners.push(t)
      if (f.options) cur.def.options = [...new Set([...(cur.def.options ?? []), ...f.options])]
      if (f.labels) cur.def.labels = [...new Set([...(cur.def.labels ?? []), ...f.labels])]
      if (!cur.def.label.split(' / ').includes(f.label)) cur.def.label += ' / ' + f.label
    }
  }
  const list = [...out.values()]
  if (withSpace) list.push({ id: '_space', def: SPACE_DEF, owners: typeIds.map((id) => typeOf(types, id)), space: true })
  return list
}

const sameValue = (a: FieldValue, b: FieldValue) => {
  if (isBlankValue(a) && isBlankValue(b)) return true
  const ta = asTagIds(a)
  const tb = asTagIds(b)
  if (ta.length || tb.length) return ta.length === tb.length && ta.every((x) => tb.includes(x))
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

/** Values a new record starts with, which aren't really "your" data either. */
const STARTING: Record<string, Record<string, FieldValue>> = { task: { priority: 'Normal' } }
const meaningful = (e: Entity, key: string, v: FieldValue) => !isBlankValue(v) && STARTING[e.typeId]?.[key] !== v

const listWords = (xs: string[]) => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1])
const records = (n: number) => `${n} record${n === 1 ? '' : 's'}`

/**
 * Set one field on many records. Pick a field (from every field the selected types have), a value,
 * then confirm: how many change, how many lose a value they had, how many don't have the field.
 */
export function BulkEdit({ selected, onClose, onDone }: { selected: Entity[]; onClose: () => void; onDone: (msg: string) => void }) {
  const types = useStore((s) => s.types)
  const tags = useStore((s) => s.tags)
  const spaces = useStore((s) => s.spaces)
  const entities = useStore((s) => s.entities)
  const updateEntities = useStore((s) => s.updateEntities)
  const fields = useMemo(() => coveringFields(selected, types, spaces.length > 1), [selected, types, spaces.length])

  const [fieldId, setFieldId] = useState(fields[0]?.id ?? '')
  const field = fields.find((f) => f.id === fieldId)
  const isTags = field?.def.type === 'tags'
  const [mode, setMode] = useState<Mode>(isTags ? 'add' : 'set')
  const [value, setValue] = useState<FieldValue>(field?.space ? spaceOf(selected[0]) : null)
  const [step, setStep] = useState<'pick' | 'confirm'>('pick')

  const pickField = (id: string) => {
    const f = fields.find((x) => x.id === id)
    setFieldId(id)
    setMode(f?.def.type === 'tags' ? 'add' : 'set')
    setValue(f?.space ? spaceOf(selected[0]) : f?.def.type === 'checkbox' ? true : null)
  }

  // what each selected record would become
  const plan = useMemo(() => {
    const res = { change: [] as Entity[], replaced: 0, same: 0, skipped: [] as Entity[], patches: {} as Record<string, Partial<Entity>> }
    if (!field) return res
    const key = field.def.key
    const owners = new Set(field.owners.map((t) => t.id))
    const ids = asTagIds(value)
    for (const e of selected) {
      if (!owners.has(e.typeId)) {
        res.skipped.push(e)
        continue
      }
      if (field.space) {
        if (spaceOf(e) === value) res.same++
        else {
          res.change.push(e)
          res.replaced++
          res.patches[e.id] = { space: String(value) }
        }
        continue
      }
      const old = e.fields[key]
      let next: FieldValue
      if (mode === 'clear') next = field.def.type === 'checkbox' ? false : null
      else if (mode === 'add') next = [...new Set([...asTagIds(old), ...ids])]
      else if (mode === 'remove') next = asTagIds(old).filter((x) => !ids.includes(x))
      else next = value ?? null
      if (sameValue(old, next)) {
        res.same++
        continue
      }
      res.change.push(e)
      // adding tags keeps what was there; anything else replaces or removes it
      if (mode !== 'add' && meaningful(e, key, old)) res.replaced++
      const fieldsPatch: Record<string, FieldValue> = { ...e.fields, [key]: next }
      if (e.typeId === 'task' && key === 'done') fieldsPatch.completedAt = next ? new Date().toISOString() : null
      res.patches[e.id] = { fields: fieldsPatch }
    }
    return res
  }, [field, mode, value, selected])

  if (!field)
    return (
      <Modal title="Edit field" onClose={onClose}>
        <p className="muted">These records have no fields in common to edit.</p>
      </Modal>
    )

  const label = field.def.label
  const needsValue = mode !== 'clear' && !(isTags ? asTagIds(value).length : field.def.type === 'checkbox' || !isBlankValue(value))
  const valueWords = (() => {
    if (field.space) return spaces.find((s) => s.id === value)?.name ?? '?'
    if (mode === 'clear') return 'cleared'
    if (isTags) return listWords(tagsOf(value, tags).map((t) => `“${tagLabel(t)}”`))
    if (field.def.type === 'checkbox') return value ? 'checked' : 'unchecked'
    if (field.def.type === 'person') return entities.find((e) => e.id === value)?.title ?? '?'
    if (field.def.type === 'date' && typeof value === 'string' && value) return format(new Date(value + 'T12:00:00'), 'MMM d, yyyy')
    return `“${fieldText(value, tags)}”`
  })()
  const action = field.space
    ? `move to ${valueWords}`
    : mode === 'add'
      ? `get ${valueWords} added`
      : mode === 'remove'
        ? `lose ${valueWords}`
        : mode === 'clear'
          ? `have ${label} cleared`
          : `have ${label} set to ${valueWords}`
  // "Goals and Tasks have no Status field"
  const skippedTypes = [...new Set(plan.skipped.map((e) => e.typeId))].map((id) => typeOf(types, id).plural)

  if (step === 'confirm') {
    const n = plan.change.length
    return (
      <Modal
        title={field.space ? `Move ${records(n)}?` : `Change ${label} on ${records(n)}?`}
        onClose={onClose}
        footer={
          <>
            <button className="btn ghost" onClick={() => setStep('pick')}>
              Back
            </button>
            <span className="spacer" />
            <button
              className={'btn ' + (plan.replaced ? 'danger' : 'primary')}
              disabled={!n}
              onClick={() => {
                updateEntities(plan.patches)
                onDone(field.space ? `Moved ${records(n)} to ${valueWords}` : `Changed ${label} on ${records(n)}`)
              }}
            >
              {field.space ? `Move ${records(n)}` : `Change ${records(n)}`}
            </button>
          </>
        }
      >
        <ul className="bulk-summary">
          <li>
            <b>{records(n)}</b> will {action}.
          </li>
          {plan.replaced > 0 && !field.space && mode !== 'remove' && (
            <li className="warn-line">
              <b>{plan.replaced}</b> of them {plan.replaced === 1 ? 'has' : 'have'} a value now that will be {mode === 'clear' ? 'removed' : 'replaced'}.
            </li>
          )}
          {plan.same > 0 && (
            <li className="muted">
              {records(plan.same)} {mode === 'remove' ? (plan.same === 1 ? 'doesn’t have it' : 'don’t have it') : plan.same === 1 ? 'already has this' : 'already have this'}{' '}
              and {plan.same === 1 ? 'stays' : 'stay'} as {plan.same === 1 ? 'it is' : 'they are'}.
            </li>
          )}
          {plan.skipped.length > 0 && (
            <li className="muted">
              {records(plan.skipped.length)} {plan.skipped.length === 1 ? 'is' : 'are'} skipped: {listWords(skippedTypes)} have no {label} field.
            </li>
          )}
        </ul>
        {field.space && n > 0 && <p className="muted small">Their notes and links stay where they are now.</p>}
        <p className="undo-warning">{n ? 'This can’t be undone.' : 'Nothing would change.'}</p>
      </Modal>
    )
  }

  return (
    <Modal
      title={`Edit ${records(selected.length)}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <span className="spacer" />
          <button className="btn primary" disabled={needsValue} onClick={() => setStep('confirm')}>
            Review…
          </button>
        </>
      }
    >
      <div className="form">
        <label>
          Field
          <select value={fieldId} onChange={(e) => pickField(e.target.value)}>
            {fields.map((f) => {
              const n = selected.filter((e) => f.owners.some((t) => t.id === e.typeId)).length
              return (
                <option key={f.id} value={f.id}>
                  {f.def.label}
                  {n < selected.length ? ` (${n} of ${selected.length})` : ''}
                </option>
              )
            })}
          </select>
        </label>
        {!field.space && (
          <div className="seg bulk-mode" role="radiogroup" aria-label="Change">
            {(isTags ? (['add', 'remove', 'set'] as Mode[]) : field.def.type === 'checkbox' ? (['set'] as Mode[]) : (['set', 'clear'] as Mode[])).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                className={mode === m ? 'sel' : ''}
                onClick={() => setMode(m)}
              >
                {{ set: isTags ? 'Replace with' : 'Set to', clear: 'Clear', add: 'Add', remove: 'Remove' }[m]}
              </button>
            ))}
          </div>
        )}
        {field.space ? (
          <SpacePicker value={String(value)} onChange={(v) => setValue(v)} label="Move to" />
        ) : (
          mode !== 'clear' && (
            <div className="bulk-value">
              <FieldInput def={field.def} value={value} onChange={setValue} />
              {field.def.type === 'checkbox' && <span>{value ? 'Checked' : 'Unchecked'}</span>}
            </div>
          )
        )}
        {plan.skipped.length > 0 && (
          <p className="muted small">
            {listWords(skippedTypes)} have no {label} field: {records(plan.skipped.length)} will be skipped.
          </p>
        )}
      </div>
    </Modal>
  )
}

/** Delete many records after saying exactly what goes. */
export function BulkDelete({ selected, onClose, onDone }: { selected: Entity[]; onClose: () => void; onDone: (msg: string) => void }) {
  const types = useStore((s) => s.types)
  const entities = useStore((s) => s.entities)
  const links = useStore((s) => s.links)
  const deleteEntities = useStore((s) => s.deleteEntities)
  const ids = new Set(selected.map((e) => e.id))
  // notes go with the records they're on (unless they're also on something that stays)
  const nNotes = entities.filter((n) => isNote(n) && !ids.has(n.id) && (() => {
    const on = linkedIds(links, n.id)
    return on.length > 0 && on.every((o) => ids.has(o))
  })()).length
  const byType = new Map<string, number>()
  for (const e of selected) byType.set(e.typeId, (byType.get(e.typeId) ?? 0) + 1)
  const parts = [...byType].map(([id, n]) => {
    const t = typeOf(types, id)
    return `${n} ${n === 1 ? t.name.toLowerCase() : t.plural.toLowerCase()}`
  })
  return (
    <Modal
      title={`Delete ${records(selected.length)}?`}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <span className="spacer" />
          <button
            className="btn danger"
            onClick={() => {
              deleteEntities([...ids])
              onDone(`Deleted ${records(selected.length)}`)
            }}
          >
            Delete {records(selected.length)}
          </button>
        </>
      }
    >
      <ul className="bulk-summary">
        <li>
          <b>{listWords(parts)}</b> will be deleted{nNotes ? `, with ${nNotes} note${nNotes === 1 ? '' : 's'}` : ''}.
        </li>
        <li className="muted">Their links go too; events they were on stay, without them.</li>
      </ul>
      <p className="undo-warning">This can’t be undone.</p>
    </Modal>
  )
}

/** The Tags field a type's records get tagged through: the first one you can see. */
const tagFieldOf = (t: EntityType) => t.fields.find((f) => f.type === 'tags' && !f.hidden)

/**
 * Add tags to (or take them off) every selected record in one go, whatever its type: each record uses
 * its type's Tags field. Types without one can be given one on the way.
 */
export function BulkTag({
  selected,
  initialMode = 'add',
  onClose,
  onDone,
}: {
  selected: Entity[]
  initialMode?: 'add' | 'remove'
  onClose: () => void
  onDone: (msg: string) => void
}) {
  const types = useStore((s) => s.types)
  const tags = useStore((s) => s.tags)
  const upsertType = useStore((s) => s.upsertType)
  const updateEntities = useStore((s) => s.updateEntities)
  const [ids, setIds] = useState<string[]>([])
  const [mode, setMode] = useState<'add' | 'remove'>(initialMode)
  const [addField, setAddField] = useState(true)
  const [step, setStep] = useState<'pick' | 'confirm'>('pick')

  const typeIds = [...new Set(selected.map((e) => e.typeId))]
  const lacking = typeIds.map((id) => typeOf(types, id)).filter((t) => !tagFieldOf(t))
  const giveField = mode === 'add' && addField && lacking.length > 0

  const plan = useMemo(() => {
    const res = { change: 0, had: 0, same: 0, skipped: [] as Entity[], patches: {} as Record<string, Partial<Entity>>, newFields: {} as Record<string, FieldDef> }
    for (const t of lacking) res.newFields[t.id] = { key: t.fields.some((f) => f.key === 'tags') ? 'tags_' + Math.random().toString(36).slice(2, 6) : 'tags', label: 'Tags', type: 'tags' }
    for (const e of selected) {
      const t = typeOf(types, e.typeId)
      const f = tagFieldOf(t) ?? (giveField ? res.newFields[t.id] : undefined)
      if (!f) {
        res.skipped.push(e)
        continue
      }
      const old = asTagIds(e.fields[f.key])
      const next = mode === 'add' ? [...new Set([...old, ...ids])] : old.filter((x) => !ids.includes(x))
      if (next.length === old.length) {
        res.same++
        continue
      }
      res.change++
      if (mode === 'remove') res.had++
      res.patches[e.id] = { fields: { ...e.fields, [f.key]: next } }
    }
    return res
  }, [selected, types, ids, mode, giveField, lacking])

  const names = listWords(tagsOf(ids, tags).map((t) => `“${tagLabel(t)}”`))
  const lackingNames = listWords(lacking.map((t) => t.plural))
  const skippedTypes = listWords([...new Set(plan.skipped.map((e) => typeOf(types, e.typeId).plural))])
  const apply = () => {
    if (giveField) for (const t of lacking) upsertType({ ...t, fields: [...t.fields, plan.newFields[t.id]] })
    updateEntities(plan.patches)
    onDone(`${mode === 'add' ? 'Tagged' : 'Untagged'} ${records(plan.change)}`)
  }

  if (step === 'confirm')
    return (
      <Modal
        title={`${mode === 'add' ? 'Tag' : 'Untag'} ${records(plan.change)}?`}
        onClose={onClose}
        footer={
          <>
            <button className="btn ghost" onClick={() => setStep('pick')}>
              Back
            </button>
            <span className="spacer" />
            <button className={'btn ' + (mode === 'remove' ? 'danger' : 'primary')} disabled={!plan.change} onClick={apply}>
              {mode === 'add' ? 'Tag' : 'Untag'} {records(plan.change)}
            </button>
          </>
        }
      >
        <ul className="bulk-summary">
          <li>
            <b>{records(plan.change)}</b> will {mode === 'add' ? 'get' : 'lose'} {names}.
          </li>
          {plan.same > 0 && (
            <li className="muted">
              {records(plan.same)} {mode === 'add' ? 'already have' : 'don’t have'} {ids.length > 1 ? 'them' : 'it'} and stay as they are.
            </li>
          )}
          {giveField && (
            <li>
              {lackingNames} get a Tags field.
            </li>
          )}
          {plan.skipped.length > 0 && (
            <li className="muted">
              {records(plan.skipped.length)} {plan.skipped.length === 1 ? 'is' : 'are'} skipped: {skippedTypes} have no Tags field.
            </li>
          )}
        </ul>
        <p className="undo-warning">{plan.change ? 'This can’t be undone.' : 'Nothing would change.'}</p>
      </Modal>
    )

  return (
    <Modal
      title={`${mode === 'add' ? 'Add tags to' : 'Remove tags from'} ${records(selected.length)}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <span className="spacer" />
          <button className="btn primary" disabled={!ids.length} onClick={() => setStep('confirm')}>
            Review…
          </button>
        </>
      }
    >
      <div className="form">
        <div className="seg bulk-mode" role="radiogroup" aria-label="Change">
          {(['add', 'remove'] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} className={mode === m ? 'sel' : ''} onClick={() => setMode(m)}>
              {m === 'add' ? 'Add tags' : 'Remove tags'}
            </button>
          ))}
        </div>
        <TagInput value={ids} onChange={setIds} />
        {lacking.length > 0 &&
          (mode === 'add' ? (
            <label className="check small">
              <input type="checkbox" checked={addField} onChange={(e) => setAddField(e.target.checked)} />
              {lackingNames} {lacking.length === 1 ? 'has' : 'have'} no Tags field: add one
            </label>
          ) : (
            <p className="muted small">{lackingNames} have no Tags field and will be skipped.</p>
          ))}
      </div>
    </Modal>
  )
}
