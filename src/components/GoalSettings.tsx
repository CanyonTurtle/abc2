import { goalConfig } from '../lib/goals'
import { useStore } from '../store'
import type { Entity, FieldValue } from '../types'

/** Edits the goal-specific configuration (target / period / data source / widget). */
export function GoalSettings({ goal }: { goal: Entity }) {
  const setField = useStore((s) => s.setField)
  const cfg = goalConfig(goal)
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
          <select value={cfg.source} onChange={(e) => set('source', e.target.value)}>
            <option value="manual">Manual check-ins</option>
            <option value="events">Calendar events linked to it</option>
            <option value="tasks">Completed linked tasks</option>
          </select>
        </label>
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
