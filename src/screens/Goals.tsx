import { useState } from 'react'
import { Link } from 'react-router-dom'
import { GoalTile } from '../components/GoalWidget'
import { RoutineIcon } from '../components/Icons'
import { NewGoalModal } from '../components/NewGoal'
import { Empty } from '../components/ui'
import { useStore } from '../store'
import { routineState } from '../lib/routines'

/** Routines due now or in progress, for the badge on the Routines button. */
function useDueRoutines() {
  const routines = useStore((s) => s.routines)
  const sessions = useStore((s) => s.sessions)
  return routines.filter((r) => {
    const st = routineState(r, sessions).state
    return st === 'due' || st === 'inProgress'
  }).length
}

export function Goals() {
  const entities = useStore((s) => s.entities)
  const order = useStore((s) => s.dashboardOrder)
  const setOrder = useStore((s) => s.setDashboardOrder)
  const [creating, setCreating] = useState(false)
  const [dragId, setDragId] = useState<string | null>(null)

  const due = useDueRoutines()
  const goals = entities.filter((e) => e.typeId === 'goal' && !e.archived)
  const pos = (id: string) => {
    const i = order.indexOf(id)
    return i < 0 ? 9999 : i
  }
  const shown = goals.filter((g) => g.fields.showOnDashboard).sort((a, b) => pos(a.id) - pos(b.id))
  const hidden = goals.filter((g) => !g.fields.showOnDashboard)

  const moveBefore = (id: string, beforeId: string) => {
    if (id === beforeId) return
    const ids = shown.map((g) => g.id).filter((x) => x !== id)
    ids.splice(ids.indexOf(beforeId), 0, id)
    setOrder([...ids, ...order.filter((x) => !ids.includes(x))])
  }

  return (
    <div className="screen">
      <header className="screen-head goals-head">
        <h1 title={`${shown.length} on your dashboard · drag to reorder`}>Goals</h1>
        <div className="row">
          <Link className="btn small" to="/routines">
            <RoutineIcon /> Routines{due > 0 && <span className="badge">{due}</span>}
          </Link>
          <button className="btn primary small" onClick={() => setCreating(true)}>
            ＋ Goal
          </button>
        </div>
      </header>

      {shown.length === 0 ? (
        <Empty>
          No goals on the dashboard yet. Create one — progress can come from manual check-ins, calendar
          events, or completed tasks.
        </Empty>
      ) : (
        <div className="widget-grid">
          {shown.map((g) => (
            <div
              key={g.id}
              draggable
              className={'widget-slot' + (dragId === g.id ? ' dragging' : '')}
              onDragStart={() => setDragId(g.id)}
              onDragEnd={() => setDragId(null)}
              onDragOver={(e) => {
                e.preventDefault()
                if (dragId) moveBefore(dragId, g.id)
              }}
            >
              <GoalTile goal={g} />
            </div>
          ))}
        </div>
      )}

      {hidden.length > 0 && (
        <section className="card" style={{ marginTop: 24 }}>
          <h3>Not on dashboard</h3>
          <ul className="plain-list">
            {hidden.map((g) => (
              <li key={g.id}>
                <Link to={`/entities/${g.id}`}>🎯 {g.title}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {creating && <NewGoalModal onClose={() => setCreating(false)} />}
    </div>
  )
}
