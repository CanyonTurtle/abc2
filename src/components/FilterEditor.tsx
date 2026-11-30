import { type CSSProperties } from 'react'
import { EVENTS, EVENTS_LOOK, OPS, SORTS, filterFields } from '../lib/views'
import { uid, useStore } from '../store'
import type { Condition, Entity, SortKey, ViewFilter } from '../types'
import { EntityChip, EntityPicker, PersonSelect } from './ui'

export type FilterSection = 'type' | 'space' | 'where' | 'linked' | 'sort'

/** Edit a ViewFilter: types, conditions (all/any), linked-to, completed tasks, sort. `section` shows just one part. */
export function FilterEditor({ filter, onChange, section }: { filter: ViewFilter; onChange: (f: ViewFilter) => void; section?: FilterSection }) {
  const show = (k: FilterSection) => !section || section === k
  const types = useStore((s) => s.types)
  const entities = useStore((s) => s.entities)
  const spaces = useStore((s) => s.spaces)
  const tags = useStore((s) => s.tags)
  const fields = filterFields(types, filter.types)
  const set = (patch: Partial<ViewFilter>) => onChange({ ...filter, ...patch })
  const setCond = (id: string, patch: Partial<Condition>) =>
    set({ conditions: filter.conditions.map((c) => (c.id === id ? { ...c, ...patch } : c)) })

  const addCondition = () => {
    const f = fields.find((x) => !x.key.startsWith('_')) ?? fields[0]
    set({ conditions: [...filter.conditions, { id: uid(), field: f.key, op: OPS[f.type][0].op, value: '' }] })
  }

  const showsTasks = !filter.types.length || filter.types.includes('task')
  const linked = filter.linkedTo.map((id) => entities.find((e) => e.id === id)).filter((e): e is Entity => !!e)

  return (
    <div className="filter-editor">
      {show('type') && (
      <div className="fe-section">
        {!section && <div className="label">Show</div>}
        <div className="filter-chips wrap">
          <button
            type="button"
            className={'fchip' + (!filter.types.length ? ' sel' : '')}
            onClick={() => set({ types: [] })}
          >
            Everything
          </button>
          {types.map((t) => {
            const on = filter.types.includes(t.id)
            return (
              <button
                type="button"
                key={t.id}
                className={'fchip' + (on ? ' sel' : '')}
                style={{ '--c': t.color } as CSSProperties}
                aria-pressed={on}
                onClick={() => set({ types: on ? filter.types.filter((x) => x !== t.id) : [...filter.types, t.id] })}
              >
                {t.icon} {t.plural}
              </button>
            )
          })}
          <button
            type="button"
            className={'fchip' + (filter.types.includes(EVENTS) ? ' sel' : '')}
            style={{ '--c': EVENTS_LOOK.color } as CSSProperties}
            aria-pressed={filter.types.includes(EVENTS)}
            onClick={() => set({ types: filter.types.includes(EVENTS) ? filter.types.filter((x) => x !== EVENTS) : [...filter.types, EVENTS] })}
          >
            {EVENTS_LOOK.icon} {EVENTS_LOOK.plural}
          </button>
        </div>
        {!filter.types.includes(EVENTS) && <div className="muted small">Events only show when you pick them.</div>}
      </div>
      )}

      {show('space') && spaces.length > 1 && (
        <div className="fe-section">
          <div className="label">In space</div>
          <div className="filter-chips wrap">
            <button type="button" className={'fchip' + (!filter.spaces?.length ? ' sel' : '')} onClick={() => set({ spaces: [] })}>
              Any space
            </button>
            {spaces.map((sp) => {
              const on = !!filter.spaces?.includes(sp.id)
              return (
                <button
                  type="button"
                  key={sp.id}
                  className={'fchip' + (on ? ' sel' : '')}
                  style={{ '--c': sp.color } as CSSProperties}
                  aria-pressed={on}
                  onClick={() => set({ spaces: on ? (filter.spaces ?? []).filter((x) => x !== sp.id) : [...(filter.spaces ?? []), sp.id] })}
                >
                  {sp.icon} {sp.name}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {show('where') && (
      <div className="fe-section">
        <div className="label row between">
          <span>{section ? '' : 'Where'}</span>
          {filter.conditions.length > 1 && (
            <span className="match-toggle">
              match
              <select value={filter.match} onChange={(e) => set({ match: e.target.value as ViewFilter['match'] })}>
                <option value="all">all</option>
                <option value="any">any</option>
              </select>
            </span>
          )}
        </div>
        {filter.conditions.map((c) => {
          const f = fields.find((x) => x.key === c.field) ?? fields[0]
          const ops = OPS[f.type]
          const spec = ops.find((o) => o.op === c.op) ?? ops[0]
          return (
            <div key={c.id} className="cond-row">
              <select
                aria-label="Field"
                value={f.key}
                onChange={(e) => {
                  const nf = fields.find((x) => x.key === e.target.value)!
                  setCond(c.id, { field: nf.key, op: OPS[nf.type][0].op, value: '' })
                }}
              >
                {fields.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </select>
              <select aria-label="Operator" value={spec.op} onChange={(e) => setCond(c.id, { op: e.target.value as Condition['op'] })}>
                {ops.map((o) => (
                  <option key={o.op} value={o.op}>
                    {o.label}
                  </option>
                ))}
              </select>
              {spec.needs === 'tag' ? (
                <select aria-label="Value" value={c.value ?? ''} onChange={(e) => setCond(c.id, { value: e.target.value })}>
                  <option value="">—</option>
                  {tags.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.icon ? `${t.icon} ${t.name}` : t.name}
                    </option>
                  ))}
                </select>
              ) : spec.needs === 'person' ? (
                <PersonSelect label="Value" value={c.value ?? ''} onChange={(id) => setCond(c.id, { value: id })} />
              ) : spec.needs === 'option' ? (
                <select aria-label="Value" value={c.value ?? ''} onChange={(e) => setCond(c.id, { value: e.target.value })}>
                  <option value="">—</option>
                  {(f.options ?? []).map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              ) : spec.needs === 'date' ? (
                <input aria-label="Value" type="date" value={c.value ?? ''} onChange={(e) => setCond(c.id, { value: e.target.value })} />
              ) : spec.needs ? (
                <input
                  aria-label="Value"
                  type={spec.needs === 'text' ? 'text' : 'number'}
                  inputMode={spec.needs === 'text' ? undefined : 'numeric'}
                  placeholder={spec.needs === 'days' ? 'days' : ''}
                  value={c.value ?? ''}
                  onChange={(e) => setCond(c.id, { value: e.target.value })}
                />
              ) : (
                <span className="cond-spacer" />
              )}
              <button
                type="button"
                className="icon-btn"
                aria-label="Remove condition"
                onClick={() => set({ conditions: filter.conditions.filter((x) => x.id !== c.id) })}
              >
                ✕
              </button>
            </div>
          )
        })}
        <button type="button" className="btn small" onClick={addCondition}>
          ＋ Condition
        </button>
      </div>
      )}

      {show('linked') && (
      <div className="fe-section">
        {!section && <div className="label">Linked to</div>}
        {linked.length > 0 && (
          <div className="chips">
            {linked.map((e) => (
              <EntityChip key={e.id} entity={e} noLink onRemove={() => set({ linkedTo: filter.linkedTo.filter((x) => x !== e.id) })} />
            ))}
          </div>
        )}
        <EntityPicker
          placeholder="Only records linked to… (e.g. a project)"
          exclude={filter.linkedTo}
          noCreate
          onPick={(id) => set({ linkedTo: [...filter.linkedTo, id] })}
        />
      </div>
      )}

      {show('sort') && (
      <div className="fe-section row wrap fe-foot">
        <label>
          Sort
          <select value={filter.sort ?? 'updated'} onChange={(e) => set({ sort: e.target.value as SortKey })}>
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        {showsTasks && (
          <label className="check">
            <input type="checkbox" checked={!!filter.includeDone} onChange={(e) => set({ includeDone: e.target.checked })} />
            Include completed tasks
          </label>
        )}
      </div>
      )}
    </div>
  )
}
