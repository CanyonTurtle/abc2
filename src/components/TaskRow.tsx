import { differenceInCalendarDays, format } from 'date-fns'
import { Link } from 'react-router-dom'
import { linkedIds, useStore } from '../store'
import type { Entity } from '../types'
import { EntityChip } from './ui'

export function dueLabel(due: string | undefined | null) {
  if (!due) return null
  const d = new Date(due + 'T12:00:00')
  const diff = differenceInCalendarDays(d, new Date())
  if (diff === 0) return { text: 'Today', cls: 'today' }
  if (diff === 1) return { text: 'Tomorrow', cls: '' }
  if (diff === -1) return { text: 'Yesterday', cls: 'overdue' }
  if (diff < 0) return { text: `${-diff}d overdue`, cls: 'overdue' }
  if (diff < 7) return { text: format(d, 'EEE'), cls: '' }
  return { text: format(d, 'MMM d'), cls: '' }
}

export function TaskRow({ task, hideLinked }: { task: Entity; hideLinked?: string }) {
  const toggle = useStore((s) => s.toggleTask)
  const links = useStore((s) => s.links)
  const entities = useStore((s) => s.entities)
  const done = !!task.fields.done
  const due = dueLabel(task.fields.due as string)
  const linked = linkedIds(links, task.id)
    .filter((id) => id !== hideLinked)
    .map((id) => entities.find((e) => e.id === id))
    .filter((e): e is Entity => !!e && e.typeId !== 'task')

  return (
    <div className={'task-row' + (done ? ' done' : '')}>
      <input
        type="checkbox"
        className="task-check"
        checked={done}
        onChange={() => toggle(task.id)}
        aria-label={`Mark ${task.title} ${done ? 'not done' : 'done'}`}
      />
      <div className="task-main">
        <Link to={`/entities/${task.id}`} className="task-title">
          {task.title}
        </Link>
        {(linked.length > 0 || due || task.fields.priority === 'High') && (
          <div className="task-meta">
            {task.fields.priority === 'High' && !done && <span className="pill high">High</span>}
            {due && !done && <span className={'pill ' + due.cls}>{due.text}</span>}
            {linked.slice(0, 3).map((e) => (
              <EntityChip key={e.id} entity={e} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
