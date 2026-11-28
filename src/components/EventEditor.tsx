import { format } from 'date-fns'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { linkedIds, uid, useStore } from '../store'
import type { CalEvent, Entity } from '../types'
import { ReminderPicker } from './Reminders'
import { SpacePicker } from './Spaces'
import { EntityChip, EntityPicker, Modal } from './ui'

export type ItemKind = 'event' | 'task'

/** What the planner editor should open: an existing event/task (id) or a new draft. */
export interface EditTarget {
  kind: ItemKind
  id?: string
  start: Date
  end: Date
  entityIds?: string[]
  /** new items may switch between event and task */
  allowKindSwitch?: boolean
}

export const draftTarget = (start: Date, minutes = 60, entityIds: string[] = [], kind: ItemKind = 'event'): EditTarget => ({
  kind,
  start,
  end: new Date(start.getTime() + minutes * 60000),
  entityIds,
  allowKindSwitch: true,
})

export const eventTarget = (ev: CalEvent): EditTarget => ({
  kind: 'event',
  id: ev.id,
  start: new Date(ev.start),
  end: new Date(ev.end),
})

export function taskTimes(t: Entity): { start: Date; end: Date } | null {
  if (!t.fields.start) return null
  const start = new Date(String(t.fields.start))
  const dur = Number(t.fields.duration) || 30
  return { start, end: new Date(start.getTime() + dur * 60000) }
}

export const taskTarget = (t: Entity, fallbackDay = new Date()): EditTarget => {
  const times = taskTimes(t)
  if (times) return { kind: 'task', id: t.id, ...times }
  const d = t.fields.due ? new Date(String(t.fields.due) + 'T09:00') : new Date(fallbackDay)
  if (!t.fields.due) d.setHours(9, 0, 0, 0)
  return { kind: 'task', id: t.id, start: d, end: new Date(d.getTime() + 30 * 60000) }
}

const combine = (d: string, t: string) => new Date(`${d}T${t || '00:00'}`)

export function PlanItemEditor({ target, onClose }: { target: EditTarget; onClose: () => void }) {
  const store = useStore()
  const existingEvent = target.kind === 'event' && target.id ? store.events.find((e) => e.id === target.id) : undefined
  const existingTask = target.kind === 'task' && target.id ? store.entities.find((e) => e.id === target.id) : undefined
  const isNew = !existingEvent && !existingTask

  const initialLinks = existingEvent
    ? existingEvent.entityIds
    : existingTask
      ? linkedIds(store.links, existingTask.id).filter((id) => store.entities.find((e) => e.id === id)?.typeId !== 'task')
      : (target.entityIds ?? [])

  const [kind, setKind] = useState<ItemKind>(target.kind)
  const [title, setTitle] = useState(existingEvent?.title ?? existingTask?.title ?? '')
  const [date, setDate] = useState(format(target.start, 'yyyy-MM-dd'))
  const [startT, setStartT] = useState(format(target.start, 'HH:mm'))
  const [endT, setEndT] = useState(format(target.end, 'HH:mm'))
  const [endTouched, setEndTouched] = useState(false)
  const switchKind = (k: ItemKind) => {
    setKind(k)
    if (endTouched) return
    const s = combine(format(target.start, 'yyyy-MM-dd'), startT)
    setEndT(format(new Date(s.getTime() + (k === 'task' ? 30 : 60) * 60000), 'HH:mm'))
  }
  const [allDay, setAllDay] = useState(!!existingEvent?.allDay)
  const [noTime, setNoTime] = useState(!!existingTask && !existingTask.fields.start)
  const [location, setLocation] = useState(existingEvent?.location ?? '')
  const [description, setDescription] = useState(existingEvent?.description ?? '')
  const [priority, setPriority] = useState(String(existingTask?.fields.priority ?? 'Normal'))
  const [done, setDone] = useState(!!existingTask?.fields.done)
  const [entityIds, setEntityIds] = useState<string[]>(initialLinks)
  const [reminders, setReminders] = useState<number[] | undefined>(existingEvent ? existingEvent.reminders : existingTask?.reminders)
  const [space, setSpace] = useState(existingEvent?.space ?? existingTask?.space ?? store.defaultSpace)

  const save = () => {
    const start = combine(date, allDay ? '00:00' : startT)
    let end = combine(date, allDay ? '23:59' : endT)
    if (end <= start) end = new Date(start.getTime() + 30 * 60000)
    const first = store.entities.find((e) => e.id === entityIds[0])
    const fallbackTitle = kind === 'task' ? 'Untitled task' : first ? `Time with ${first.title}` : 'Untitled event'
    const t = title.trim() || fallbackTitle

    if (kind === 'event') {
      store.upsertEvent({
        id: existingEvent?.id ?? uid(),
        title: t,
        start: start.toISOString(),
        end: end.toISOString(),
        allDay,
        location,
        description,
        entityIds,
        reminders,
        space,
      })
    } else {
      const timeFields = noTime
        ? { start: null, duration: null }
        : { start: start.toISOString(), duration: Math.round((end.getTime() - start.getTime()) / 60000) }
      let taskId: string
      if (existingTask) {
        taskId = existingTask.id
        const becameDone = done && !existingTask.fields.done
        store.updateEntity(taskId, {
          title: t,
          reminders,
          space,
          fields: {
            ...existingTask.fields,
            ...timeFields,
            due: date,
            priority,
            done,
            completedAt: done ? (becameDone ? new Date().toISOString() : existingTask.fields.completedAt) : null,
          },
        })
      } else {
        taskId = store.createEntity('task', t, { done: false, due: date, priority, ...timeFields }, { space }).id
        if (reminders !== undefined) store.updateEntity(taskId, { reminders })
      }
      // sync links to match the chips
      const before = new Set(initialLinks)
      for (const id of entityIds) if (!before.has(id)) store.link(taskId, id)
      for (const id of before) if (!entityIds.includes(id)) store.unlink(taskId, id)
    }
    onClose()
  }

  const remove = () => {
    if (!confirm(`Delete this ${kind}?`)) return
    if (existingEvent) store.deleteEvent(existingEvent.id)
    if (existingTask) store.deleteEntity(existingTask.id)
    onClose()
  }

  const linked = entityIds.map((id) => store.entities.find((e) => e.id === id)).filter((e): e is Entity => !!e)
  const showTimes = kind === 'event' ? !allDay : !noTime

  return (
    <Modal
      title={isNew ? (kind === 'task' ? 'New task' : 'New event') : kind === 'task' ? 'Edit task' : 'Edit event'}
      onClose={onClose}
      footer={
        <>
          {!isNew && (
            <button className="btn danger ghost" onClick={remove}>
              Delete
            </button>
          )}
          {existingTask && (
            <Link className="btn ghost" to={`/entities/${existingTask.id}`} onClick={onClose}>
              Open page
            </Link>
          )}
          <span className="spacer" />
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save}>
            Save
          </button>
        </>
      }
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        {isNew && target.allowKindSwitch && (
          <div className="seg kind-seg" role="tablist" aria-label="Item type">
            <button type="button" role="tab" aria-selected={kind === 'event'} className={kind === 'event' ? 'sel' : ''} onClick={() => switchKind('event')}>
              🗓 Event
            </button>
            <button type="button" role="tab" aria-selected={kind === 'task'} className={kind === 'task' ? 'sel' : ''} onClick={() => switchKind('task')}>
              📋 Task
            </button>
          </div>
        )}
        <div className="row">
          <SpacePicker value={space} onChange={setSpace} compact />
          {kind === 'task' && existingTask && (
            <input type="checkbox" className="task-check big" checked={done} onChange={(e) => setDone(e.target.checked)} aria-label="Done" />
          )}
          <input
            className="title-input"
            autoFocus={isNew}
            enterKeyHint="done"
            placeholder={kind === 'task' ? 'What needs doing?' : "What's happening?"}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className={'when' + (showTimes ? '' : ' no-times')}>
          <label className="when-date">
            {kind === 'task' ? 'Day' : 'Date'}
            <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </label>
          {showTimes && (
            <>
              <label>
                Start
                <input type="time" step={900} value={startT} onChange={(e) => setStartT(e.target.value)} />
              </label>
              <label>
                End
                <input type="time" step={900} value={endT} onChange={(e) => {
                    setEndT(e.target.value)
                    setEndTouched(true)
                  }} />
              </label>
            </>
          )}
          {kind === 'event' ? (
            <label className="check">
              <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
              All day
            </label>
          ) : (
            <label className="check">
              <input type="checkbox" checked={noTime} onChange={(e) => setNoTime(e.target.checked)} />
              Any time
            </label>
          )}
        </div>
        {kind === 'event' ? (
          <>
            <label>
              Location
              <input value={location} onChange={(e) => setLocation(e.target.value)} />
            </label>
            <label>
              Notes
              <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
            </label>
          </>
        ) : (
          <label>
            Priority
            <select value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option>Low</option>
              <option>Normal</option>
              <option>High</option>
            </select>
          </label>
        )}
        {!(kind === 'task' && done) && (
          <ReminderPicker
            value={reminders}
            defaultValue={kind === 'task' ? store.notify.defaultTask : store.notify.defaultEvent}
            onChange={setReminders}
            mode={kind === 'task' ? (noTime ? 'anyTime' : 'timed') : allDay ? 'allDay' : 'timed'}
            allDayTime={store.notify.allDayTime}
          />
        )}
        <div className="field-block">
          <div className="label">Linked to</div>
          <div className="chips">
            {linked.map((e) => (
              <EntityChip key={e.id} entity={e} noLink onRemove={() => setEntityIds(entityIds.filter((x) => x !== e.id))} />
            ))}
          </div>
          <EntityPicker exclude={[...entityIds, ...(existingTask ? [existingTask.id] : [])]} onPick={(id) => setEntityIds((cur) => [...cur, id])} />
        </div>
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}
