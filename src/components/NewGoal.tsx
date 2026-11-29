import { useState, type CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import type { Entity, FieldValue } from '../types'
import { SpacePicker } from './Spaces'
import { EntityChip, EntityPicker, Modal } from './ui'

type TemplateId = 'people' | 'kind' | 'number' | 'tasks' | 'records' | 'custom'

const TEMPLATES: { id: TemplateId; icon: string; name: string; hint: string }[] = [
  { id: 'people', icon: '🫶', name: 'See people more', hint: 'Time together with the people you choose counts' },
  { id: 'kind', icon: '🏋️', name: 'Do something regularly', hint: 'Workouts, date nights… events of a kind count' },
  { id: 'number', icon: '📏', name: 'Track a number', hint: 'Log miles, pages or glasses as you go' },
  { id: 'tasks', icon: '✅', name: 'Finish tasks', hint: 'Tasks you link to the goal count when they’re done' },
  { id: 'records', icon: '👋', name: 'Meet new people', hint: 'Each person (or other record) you add counts' },
  { id: 'custom', icon: '⚙️', name: 'Custom', hint: 'Set every option yourself' },
]

/** New goal: pick what it measures, answer a question or two, done. */
export function NewGoalModal({ onClose }: { onClose: () => void }) {
  const kinds = useStore((s) => s.eventKinds)
  const types = useStore((s) => s.types)
  const entities = useStore((s) => s.entities)
  const createEntity = useStore((s) => s.createEntity)
  const link = useStore((s) => s.link)
  const nav = useNavigate()
  const [tpl, setTpl] = useState<TemplateId | null>(null)
  const [title, setTitle] = useState('')
  const [target, setTarget] = useState(2)
  const [period, setPeriod] = useState('week')
  const [kindId, setKindId] = useState(kinds[0]?.id ?? '')
  const [unit, setUnit] = useState('')
  const [recordType, setRecordType] = useState('person')
  const [people, setPeople] = useState<string[]>([])
  const [space, setSpace] = useState(useStore.getState().defaultSpace)

  const kind = kinds.find((k) => k.id === kindId)
  const pick = (id: TemplateId) => {
    setTpl(id)
    const k = kinds[0]
    const suggest: Record<TemplateId, [string, number, string]> = {
      people: ['See friends more', 2, 'week'],
      kind: [k ? `${k.name} 3× a week` : 'Work out 3× a week', 3, 'week'],
      number: ['Run 15 miles a week', 15, 'week'],
      tasks: ['Finish 5 tasks a week', 5, 'week'],
      records: ['Meet 4 new people a month', 4, 'month'],
      custom: ['', 1, 'week'],
    }
    const [t, n, p] = suggest[id]
    setTitle(t)
    setTarget(n)
    setPeriod(p)
    if (id === 'number') setUnit('miles')
  }

  const create = () => {
    if (!tpl || !title.trim()) return
    const fields: Record<string, FieldValue> = { target, period, widget: 'progress', showOnDashboard: true, unit: '' }
    if (tpl === 'people') Object.assign(fields, { source: 'events', unit: 'times together' })
    if (tpl === 'kind') Object.assign(fields, { source: 'kind', kindId, measure: 'count', unit: '' })
    if (tpl === 'number') Object.assign(fields, { source: 'manual', unit, widget: 'chart' })
    if (tpl === 'tasks') Object.assign(fields, { source: 'tasks', unit: 'tasks' })
    if (tpl === 'records') Object.assign(fields, { source: 'records', recordType, unit: types.find((t) => t.id === recordType)?.plural.toLowerCase() ?? '' })
    if (tpl === 'custom') Object.assign(fields, { source: 'manual' })
    const g = createEntity('goal', title.trim(), fields, { space })
    for (const id of people) link(g.id, id)
    onClose()
    nav(`/entities/${g.id}`)
  }

  const chosen = people.map((id) => entities.find((e) => e.id === id)).filter((e): e is Entity => !!e)
  const periodSelect = (
    <select aria-label="Per" value={period} onChange={(e) => setPeriod(e.target.value)}>
      <option value="day">a day</option>
      <option value="week">a week</option>
      <option value="month">a month</option>
      <option value="total">in total</option>
    </select>
  )

  if (!tpl)
    return (
      <Modal title="New goal" onClose={onClose}>
        <p className="muted small" style={{ marginTop: 0 }}>
          What should count towards it?
        </p>
        <ul className="menu-list action-sheet">
          {TEMPLATES.map((t) => (
            <li key={t.id}>
              <button className="menu-item" onClick={() => pick(t.id)} disabled={t.id === 'kind' && !kinds.length}>
                <span aria-hidden className="action-icon">
                  {t.icon}
                </span>
                <span className="action-text">
                  <span>{t.name}</span>
                  <span className="muted small">{t.id === 'kind' && !kinds.length ? 'Add an event kind first (Library → Types)' : t.hint}</span>
                </span>
                <span aria-hidden className="muted">
                  ›
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Modal>
    )

  const t = TEMPLATES.find((x) => x.id === tpl)!
  return (
    <Modal
      title={`${t.icon} ${t.name}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={() => setTpl(null)}>
            ‹ Back
          </button>
          <span className="spacer" />
          <button className="btn primary" onClick={create} disabled={!title.trim() || (tpl === 'kind' && !kindId)}>
            Create goal
          </button>
        </>
      }
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          create()
        }}
      >
        <div className="row">
          <SpacePicker value={space} onChange={setSpace} compact remember />
          <input className="title-input" autoFocus placeholder="Name the goal" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Goal name" />
        </div>

        {tpl === 'kind' && (
          <div className="kind-pick" role="radiogroup" aria-label="Kind">
            {kinds.map((k) => (
              <button
                key={k.id}
                type="button"
                role="radio"
                aria-checked={kindId === k.id}
                className={'kind-chip' + (kindId === k.id ? ' sel' : '')}
                style={{ '--c': k.color } as CSSProperties}
                onClick={() => setKindId(k.id)}
              >
                {k.icon} {k.name}
              </button>
            ))}
          </div>
        )}

        {tpl === 'records' && (
          <label>
            What counts
            <select value={recordType} onChange={(e) => setRecordType(e.target.value)}>
              {types
                .filter((x) => x.id !== 'goal' && x.id !== 'task')
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.icon} New {x.plural.toLowerCase()}
                  </option>
                ))}
            </select>
          </label>
        )}

        <div className="row wrap goal-target">
          <input type="number" min={1} step="any" inputMode="decimal" aria-label="Target" value={target} onChange={(e) => setTarget(Math.max(0, Number(e.target.value)))} />
          {tpl === 'number' ? (
            <input aria-label="Unit" placeholder="miles, pages, glasses…" value={unit} onChange={(e) => setUnit(e.target.value)} />
          ) : (
            <span className="muted">
              {tpl === 'people' ? 'times together' : tpl === 'kind' ? (kind?.name.toLowerCase() ?? 'times') : tpl === 'tasks' ? 'tasks' : tpl === 'records' ? (types.find((x) => x.id === recordType)?.plural.toLowerCase() ?? '') : 'times'}
            </span>
          )}
          {periodSelect}
        </div>

        {tpl === 'people' && (
          <div className="field-block">
            <div className="label">With</div>
            <div className="chips">
              {chosen.map((e) => (
                <EntityChip key={e.id} entity={e} noLink onRemove={() => setPeople(people.filter((x) => x !== e.id))} />
              ))}
            </div>
            <EntityPicker placeholder="Add people (or tap a view to add a group)" exclude={people} onPick={(id) => setPeople((cur) => [...cur, id])} />
            <p className="muted small">Events with any of them count. You can add more people on the goal’s page later.</p>
          </div>
        )}
        {tpl === 'tasks' && <p className="muted small">Link tasks to the goal from its page, or when you create them.</p>}
        {tpl === 'custom' && <p className="muted small">You’ll set how progress is counted on the goal’s page.</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}
