import { differenceInCalendarDays, format } from 'date-fns'
import { Link } from 'react-router-dom'
import { linkedIds, useStore } from '../store'
import type { Entity } from '../types'
import { EntityChip } from './ui'
import { PeopleStack } from './PeopleStack'
import { personOf } from '../lib/people'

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

export function TaskRow({
  task,
  hideLinked,
  onSchedule,
  onOpen,
}: {
  task: Entity
  hideLinked?: string
  /** when given, unscheduled tasks get a "put it on the timeline" button */
  onSchedule?: (t: Entity) => void
  /** when given, tapping the title opens this instead of the task page */
  onOpen?: (t: Entity) => void
}) {
  const toggle = useStore((s) => s.toggleTask)
  const links = useStore((s) => s.links)
  const entities = useStore((s) => s.entities)
  const done = !!task.fields.done
  const due = dueLabel(task.fields.due as string)
  const time = task.fields.start ? format(new Date(String(task.fields.start)), 'h:mm a') : null
  const assignee = personOf(entities, task.fields.assignee)
  const linked = linkedIds(links, task.id)
    .filter((id) => id !== hideLinked && id !== assignee?.id)
    .map((id) => entities.find((e) => e.id === id))
    .filter((e): e is Entity => !!e && e.typeId !== 'task' && e.typeId !== 'note')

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
        {onOpen ? (
          <button className="task-title link-like" onClick={() => onOpen(task)}>
            {task.title}
          </button>
        ) : (
          <Link to={`/entities/${task.id}`} className="task-title">
            {task.title}
          </Link>
        )}
        {(linked.length > 0 || assignee || due || time || task.fields.priority === 'High') && (
          <div className="task-meta">
            {time && !done && <span className="pill time">🕒 {time}</span>}
            {task.fields.priority === 'High' && !done && <span className="pill high">High</span>}
            {due && !done && <span className={'pill ' + due.cls}>{due.text}</span>}
            {assignee && <PeopleStack people={[assignee]} className="assignee" />}
            {linked.slice(0, 3).map((e) => (
              <EntityChip key={e.id} entity={e} />
            ))}
          </div>
        )}
      </div>
      {onSchedule && !done && !time && (
        <button className="icon-btn" title="Put on the timeline" aria-label={`Schedule ${task.title}`} onClick={() => onSchedule(task)}>
          🕒
        </button>
      )}
    </div>
  )
}
