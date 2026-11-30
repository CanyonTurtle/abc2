import { addDays, format } from 'date-fns'
import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { linkedIds, uid, useStore } from '../store'
import type { CalEvent, Entity, EventOutcome, Repeat } from '../types'
import { allOccurrences, dateKey, occurrenceId } from '../lib/repeat'
import { RepeatPicker, ScopeChoice, type Scope } from './Repeat'
import { kindOf } from '../lib/outcomes'
import { ReminderPicker } from './Reminders'
import { SpacePicker } from './Spaces'
import { EntityChip, EntityPicker, FieldInput, Modal, PersonSelect } from './ui'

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
  /** new events: start with this kind and field values (e.g. when rescheduling) */
  eventKind?: string
  fields?: CalEvent['fields']
  rescheduledFrom?: string
  title?: string
  /** new items: start as an all-day event / an "any time" task */
  allDay?: boolean
  anyTime?: boolean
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

/** The editor can hand over to another item (e.g. Reschedule opens the follow-up event). */
export function PlanItemEditor({ target, onClose }: { target: EditTarget; onClose: () => void }) {
  const [cur, setCur] = useState(target)
  return <ItemEditor key={`${cur.kind}:${cur.id ?? ''}:${cur.start.getTime()}:${cur.rescheduledFrom ?? ''}`} target={cur} onClose={onClose} onSwitch={setCur} />
}

function ItemEditor({ target, onClose, onSwitch }: { target: EditTarget; onClose: () => void; onSwitch: (t: EditTarget) => void }) {
  const store = useStore()
  // an event, or one occurrence of a series (its id is `${seriesId}~${date}`)
  const existingEvent = target.kind === 'event' && target.id ? allOccurrences(store.events).find((e) => e.id === target.id) : undefined
  const series = existingEvent?.seriesId ? store.events.find((e) => e.id === existingEvent.seriesId && e.repeat) : undefined
  const existingTask = target.kind === 'task' && target.id ? store.entities.find((e) => e.id === target.id) : undefined
  const isNew = !existingEvent && !existingTask

  const initialLinks = existingEvent
    ? existingEvent.entityIds
    : existingTask
      ? linkedIds(store.links, existingTask.id).filter((id) => store.entities.find((e) => e.id === id)?.typeId !== 'task' && store.entities.find((e) => e.id === id)?.typeId !== 'note')
      : (target.entityIds ?? [])

  const [kind, setKind] = useState<ItemKind>(target.kind)
  const [title, setTitle] = useState(existingEvent?.title ?? existingTask?.title ?? target.title ?? '')
  const [evKind, setEvKind] = useState(existingEvent?.kind ?? target.eventKind ?? '')
  const [evFields, setEvFields] = useState<NonNullable<CalEvent['fields']>>(existingEvent?.fields ?? target.fields ?? {})
  const [outcome, setOutcome] = useState<EventOutcome | ''>(existingEvent?.outcome ?? '')
  const [outcomeBy, setOutcomeBy] = useState<'me' | 'them' | ''>(existingEvent?.outcomeBy ?? '')
  const [outcomeNote, setOutcomeNote] = useState(existingEvent?.outcomeNote ?? '')
  const kindDef = kindOf(store.eventKinds, evKind)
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
  const [allDay, setAllDay] = useState(existingEvent ? !!existingEvent.allDay : !!target.allDay)
  const [noTime, setNoTime] = useState(existingTask ? !existingTask.fields.start : !!target.anyTime)
  const [location, setLocation] = useState(existingEvent?.location ?? '')
  const [description, setDescription] = useState(existingEvent?.description ?? '')
  const [priority, setPriority] = useState(String(existingTask?.fields.priority ?? 'Normal'))
  const [assignee, setAssignee] = useState(String(existingTask?.fields.assignee ?? ''))
  const [done, setDone] = useState(!!existingTask?.fields.done)
  const [entityIds, setEntityIds] = useState<string[]>(initialLinks)
  const [reminders, setReminders] = useState<number[] | undefined>(existingEvent ? existingEvent.reminders : existingTask?.reminders)
  const [space, setSpace] = useState(existingEvent?.space ?? existingTask?.space ?? store.defaultSpace)
  const initialRule = series?.repeat ?? existingEvent?.repeat ?? existingTask?.repeat
  const [repeat, setRepeat] = useState<Repeat | undefined>(initialRule)
  // a question to answer before saving or deleting an occurrence of a series
  const [ask, setAsk] = useState<{ kind: 'save' | 'delete' | 'taskTime'; ev?: CalEvent } | null>(null)

  /** Saves, or returns 'ask' when a repeating item needs "this one or the following too?" first. */
  const save = (taskScope?: Scope): CalEvent | null | 'ask' => {
    const start = combine(date, allDay ? '00:00' : startT)
    let end = combine(date, allDay ? '23:59' : endT)
    if (end <= start) end = new Date(start.getTime() + 30 * 60000)
    const first = store.entities.find((e) => e.id === entityIds[0])
    const fallbackTitle =
      kind === 'task' ? 'Untitled task' : kindDef && !first ? kindDef.name : first ? `${kindDef?.name ?? 'Time'} with ${first.title}` : 'Untitled event'
    const t = title.trim() || fallbackTitle

    if (kind === 'event') {
      const keep = new Set(kindDef?.fields.map((f) => f.key) ?? [])
      const fields = Object.fromEntries(Object.entries(evFields).filter(([k]) => keep.has(k)))
      const ev: CalEvent = {
        ...(existingEvent ?? {}),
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
        kind: kindDef?.id,
        fields: Object.keys(fields).length ? fields : undefined,
        outcome: kindDef?.outcome === 'log' ? undefined : outcome || undefined,
        outcomeBy: outcome === 'cancelled' && outcomeBy ? outcomeBy : undefined,
        outcomeNote: outcome === 'cancelled' || outcome === 'missed' ? outcomeNote.trim() || undefined : undefined,
        rescheduledFrom: existingEvent?.rescheduledFrom ?? target.rescheduledFrom,
        repeat: series ? undefined : repeat,
      }
      if (series && existingEvent) {
        // an occurrence: an outcome is always just this one; other changes ask
        if (sameRule(repeat, series.repeat) && !detailsChanged(existingEvent, ev)) store.upsertEvent(ev)
        else if (!sameRule(repeat, series.repeat)) commitOccurrence(ev, 'future')
        else {
          setAsk({ kind: 'save', ev })
          return 'ask'
        }
        return ev
      }
      if (ev.repeat && ev.outcome) {
        // becoming a series: the outcome stays with this (first) occurrence
        const { outcome, outcomeBy, outcomeNote } = ev
        store.upsertEvent({ ...ev, outcome: undefined, outcomeBy: undefined, outcomeNote: undefined })
        store.upsertEvent({ ...ev, id: occurrenceId(ev.id, dateKey(start)), repeat: undefined, seriesId: ev.id, occurrence: dateKey(start), outcome, outcomeBy, outcomeNote })
      } else store.upsertEvent(ev)
      return ev
    } else {
      const timeFields = noTime
        ? { start: null, duration: null }
        : { start: start.toISOString(), duration: Math.round((end.getTime() - start.getTime()) / 60000) }
      let taskId: string
      if (existingTask) {
        // a repeating task's time changed: for this one only, or the following ones too? (as when dragging)
        const oldStart = existingTask.fields.start ? format(new Date(String(existingTask.fields.start)), 'HH:mm') : null
        const timeChanged = (timeFields.start ? startT : null) !== oldStart || (!!timeFields.start && Number(existingTask.fields.duration) !== timeFields.duration)
        if (existingTask.repeat && repeat && sameRule(repeat, existingTask.repeat) && timeChanged && !taskScope) {
          setAsk({ kind: 'taskTime' })
          return 'ask'
        }
        taskId = existingTask.id
        const becameDone = done && !existingTask.fields.done
        store.updateEntity(taskId, {
          title: t,
          reminders,
          space,
          repeat: taskScope === 'this' ? keepSeriesTime() : taskRule(),
          fields: {
            ...existingTask.fields,
            ...timeFields,
            due: date,
            priority,
            assignee: assignee || null,
            done: existingTask.fields.done,
          },
        })
        // ticking it off here works like the checkbox (a repeating task makes its next one)
        if (becameDone || (!done && existingTask.fields.done)) store.toggleTask(taskId)
      } else {
        taskId = store.createEntity('task', t, { done: false, due: date, priority, ...(assignee ? { assignee } : {}), ...timeFields }, { space }).id
        if (reminders !== undefined || repeat) store.updateEntity(taskId, { reminders, repeat: taskRule() })
      }
      // sync links to match the chips
      const before = new Set(initialLinks)
      for (const id of entityIds) if (!before.has(id)) store.link(taskId, id)
      for (const id of before) if (!entityIds.includes(id)) store.unlink(taskId, id)
    }
    return null
  }
  /** "Just this one": the series keeps the time it had. */
  function keepSeriesTime(): Repeat | undefined {
    const rule = existingTask?.repeat
    if (!rule || rule.time || !existingTask.fields.start) return rule
    return { ...rule, time: format(new Date(String(existingTask.fields.start)), 'HH:mm'), duration: Number(existingTask.fields.duration) || 30 }
  }
  /** A repeating task remembers its time of day, so the next ones keep it. */
  function taskRule(): Repeat | undefined {
    if (!repeat) return undefined
    if (noTime) return { ...repeat, time: undefined, duration: undefined }
    const start = combine(date, startT)
    let end = combine(date, endT)
    if (end <= start) end = new Date(start.getTime() + 30 * 60000)
    return { ...repeat, time: startT, duration: Math.round((end.getTime() - start.getTime()) / 60000) }
  }
  function commitOccurrence(ev: CalEvent, scope: Scope) {
    if (!existingEvent) return
    if (scope === 'future' && !repeat) {
      // repeat turned off from here: the series ends before this one, which stays as a single event
      store.deleteOccurrence(existingEvent, 'future')
      store.upsertEvent({ ...ev, id: uid(), seriesId: undefined, occurrence: undefined, repeat: undefined })
      return
    }
    store.changeOccurrence(existingEvent, scope === 'future' ? { ...ev, repeat } : ev, scope === 'all' ? 'future' : scope)
  }
  const saveAndClose = () => {
    if (save() === 'ask') return // waiting for an answer
    onClose()
  }
  /** Save this one, then open a follow-up a week later with the same people, kind and details. */
  const reschedule = () => {
    const ev = save()
    if (!ev || ev === 'ask') return
    const s = new Date(ev.start)
    const e = new Date(ev.end)
    onSwitch({
      kind: 'event',
      start: addDays(s, 7),
      end: addDays(e, 7),
      entityIds: ev.entityIds,
      eventKind: ev.kind,
      fields: ev.fields,
      title: ev.title,
      rescheduledFrom: ev.id,
    })
  }

  const remove = () => {
    if (series) return setAsk({ kind: 'delete' })
    if (!confirm(`Delete this ${kind}?`)) return
    if (existingEvent) store.deleteEvent(existingEvent.id)
    if (existingTask) store.deleteEntity(existingTask.id)
    onClose()
  }

  const scopeDialog = ask?.kind === 'taskTime' ? (
    <ScopeChoice
      title="Change repeating task"
      noun="task"
      onCancel={() => setAsk(null)}
      onPick={(scope) => {
        save(scope === 'all' ? 'future' : scope)
        setAsk(null)
        onClose()
      }}
    />
  ) : ask && existingEvent && (
    <ScopeChoice
      title={ask.kind === 'delete' ? 'Delete repeating event' : 'Change repeating event'}
      verb={ask.kind === 'delete' ? 'Delete' : 'Change'}
      all={ask.kind === 'delete'}
      danger={ask.kind === 'delete'}
      onCancel={() => setAsk(null)}
      onPick={(scope) => {
        if (ask.kind === 'delete') store.deleteOccurrence(existingEvent, scope)
        else commitOccurrence(ask.ev!, scope)
        setAsk(null)
        onClose()
      }}
    />
  )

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
          <button className="btn primary" onClick={saveAndClose}>
            Save
          </button>
        </>
      }
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          saveAndClose()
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
        {kind === 'event' && store.eventKinds.some((k) => !k.checkin || k.id === evKind) && (
          <div className="kind-pick" role="radiogroup" aria-label="Kind">
            {store.eventKinds.filter((k) => !k.checkin || k.id === evKind).map((k) => (
              <button
                key={k.id}
                type="button"
                role="radio"
                aria-checked={evKind === k.id}
                className={'kind-chip' + (evKind === k.id ? ' sel' : '')}
                style={{ '--c': k.color } as CSSProperties}
                onClick={() => setEvKind(evKind === k.id ? '' : k.id)}
              >
                {k.icon} {k.name}
              </button>
            ))}
          </div>
        )}
        <div className="row">
          <SpacePicker value={space} onChange={setSpace} compact remember={isNew} />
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
        {!(kind === 'task' && existingTask?.fields.done) && (
          <RepeatPicker value={repeat} first={combine(date, startT)} onChange={setRepeat} />
        )}
        {kind === 'event' && kindDef && kindDef.fields.length > 0 && (
          <div className="kind-fields">
            {kindDef.fields.map((f) => (
              <label key={f.key}>
                {f.label}
                <FieldInput def={f} value={evFields[f.key]} onChange={(v) => setEvFields({ ...evFields, [f.key]: v })} />
              </label>
            ))}
          </div>
        )}
        {kind === 'event' && existingEvent && kindDef?.outcome !== 'log' && (
          <div className="outcome-block">
            <div className="label">Did it happen?</div>
            <div className="seg outcome-seg" role="radiogroup" aria-label="Outcome">
              {(
                [
                  ['', 'Planned'],
                  ['happened', '✅ Happened'],
                  ['cancelled', 'Cancelled'],
                  ['missed', 'Missed'],
                ] as const
              ).map(([v, label]) => (
                <button key={v} type="button" role="radio" aria-checked={outcome === v} className={outcome === v ? 'sel' : ''} onClick={() => setOutcome(v)}>
                  {label}
                </button>
              ))}
            </div>
            {(outcome === 'cancelled' || outcome === 'missed') && (
              <div className="row wrap outcome-why">
                {outcome === 'cancelled' && (
                  <select value={outcomeBy} onChange={(e) => setOutcomeBy(e.target.value as 'me' | 'them' | '')} aria-label="Cancelled by">
                    <option value="">Cancelled by…</option>
                    <option value="them">By them</option>
                    <option value="me">By me</option>
                  </select>
                )}
                <input placeholder="Reason (optional)" value={outcomeNote} onChange={(e) => setOutcomeNote(e.target.value)} />
                <button type="button" className="btn small" onClick={reschedule}>
                  ↻ Reschedule…
                </button>
              </div>
            )}
          </div>
        )}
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
          <div className="row task-who">
            <label>
              Priority
              <select value={priority} onChange={(e) => setPriority(e.target.value)}>
                <option>Low</option>
                <option>Normal</option>
                <option>High</option>
              </select>
            </label>
            <label>
              Assignee
              <PersonSelect label="Assignee" value={assignee} onChange={setAssignee} none="Nobody" />
            </label>
          </div>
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
      {scopeDialog}
    </Modal>
  )
}

const sameRule = (a?: Repeat, b?: Repeat) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** Did anything besides the outcome change? */
function detailsChanged(a: CalEvent, b: CalEvent) {
  const keys: (keyof CalEvent)[] = ['title', 'start', 'end', 'allDay', 'location', 'description', 'entityIds', 'reminders', 'space', 'kind', 'fields']
  const norm = (v: unknown) => JSON.stringify(v ?? null) || 'null'
  return keys.some((k) => norm(a[k] || undefined) !== norm(b[k] || undefined))
}
