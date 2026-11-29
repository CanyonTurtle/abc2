import { goalConfig } from '../lib/goals'
import { useStore } from '../store'
import type { Entity, FieldValue } from '../types'

/** Edits the goal-specific configuration (target / period / data source / widget). */
export function GoalSettings({ goal }: { goal: Entity }) {
  const setField = useStore((s) => s.setField)
  const kinds = useStore((s) => s.eventKinds)
  const types = useStore((s) => s.types)
  const cfg = goalConfig(goal)
  const kind = kinds.find((k) => k.id === cfg.kindId)
  const numeric = kind?.fields.filter((f) => f.type === 'number') ?? []
  const set = (k: string, v: FieldValue) => setField(goal.id, k, v)
  return (
    <div className="goal-settings">
      <div className="row wrap">
        <label>
          Target
          <input type="number" min={0} step="any" value={cfg.target} onChange={(e) => set('target', Number(e.target.value))} />
        </label>
        <label>
          Unit
          <input value={cfg.unit} placeholder="miles, pages, hangouts…" onChange={(e) => set('unit', e.target.value)} />
        </label>
        <label>
          Per
          <select value={cfg.period} onChange={(e) => set('period', e.target.value)}>
            <option value="day">Day</option>
            <option value="week">Week</option>
            <option value="month">Month</option>
            <option value="total">Total (one-off)</option>
          </select>
        </label>
      </div>
      <div className="row wrap">
        <label>
          Progress comes from
          <select
            value={cfg.source}
            onChange={(e) => {
              set('source', e.target.value)
              if (e.target.value === 'kind' && !cfg.kindId && kinds[0]) set('kindId', kinds[0].id)
            }}
          >
            <option value="manual">Check-ins you log (its own check-in kind)</option>
            <option value="events">Calendar events linked to it</option>
            <option value="kind" disabled={!kinds.length}>
              Events of a kind (e.g. workouts)
            </option>
            <option value="records">New records (e.g. people met)</option>
            <option value="tasks">Completed linked tasks</option>
          </select>
        </label>
        {cfg.source === 'kind' && (
          <>
            <label>
              Kind
              <select value={cfg.kindId} onChange={(e) => (set('kindId', e.target.value), set('measure', 'count'))}>
                {kinds.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.icon} {k.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Measure
              <select value={cfg.measure} onChange={(e) => set('measure', e.target.value)}>
                <option value="count">Number of events</option>
                {numeric.map((f) => (
                  <option key={f.key} value={f.key}>
                    Total {f.label.toLowerCase()}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {cfg.source === 'records' && (
          <label>
            Type
            <select value={cfg.recordType} onChange={(e) => set('recordType', e.target.value)}>
              {types
                .filter((t) => t.id !== 'goal' && t.id !== 'task')
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.icon} {t.plural}
                  </option>
                ))}
            </select>
          </label>
        )}
        <label>
          Widget style
          <select value={cfg.widget} onChange={(e) => set('widget', e.target.value)}>
            <option value="progress">Progress ring</option>
            <option value="streak">Streak</option>
            <option value="chart">Bar chart</option>
          </select>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={!!goal.fields.showOnDashboard}
            onChange={(e) => set('showOnDashboard', e.target.checked)}
          />
          Show on dashboard
        </label>
      </div>
    </div>
  )
}
