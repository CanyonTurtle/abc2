import { format, formatDistanceToNow, isFuture, startOfHour, addHours } from 'date-fns'
import { useMemo, useState, type CSSProperties } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { PlanItemEditor, draftTarget, eventTarget, taskTarget, taskTimes, type EditTarget } from '../components/EventEditor'
import { AppearancePicker } from '../components/Appearance'
import { GoalSettings } from '../components/GoalSettings'
import { SpacePicker } from '../components/Spaces'
import { NoteComposer, NoteList, NoteModal } from '../components/Notes'
import { isNote, noteAt, noteLine, notesOf } from '../lib/notes'
import { checkinValue, isCheckin, isCheckinKind } from '../lib/checkins'
import { goalConfig } from '../lib/goals'
import { GoalWidget } from '../components/GoalWidget'
import { TaskRow } from '../components/TaskRow'
import { DateButton, Empty, EntityChip, EntityPicker, FieldDisplay, FieldInput, TypeBadge } from '../components/ui'
import { linkedIds, lookOf, spaceOf, typeOf, useOccurrences, useStore } from '../store'
import type { CalEvent, Entity, FieldDef, FieldValue, Tag } from '../types'
import { ReachButtons } from '../components/ListField'
import { fieldText, isBlankValue } from '../lib/fields'
import { eventStatus, kindOf, OUTCOME_LABEL, outcomeSummary } from '../lib/outcomes'

export function EntityDetail() {
  const { id } = useParams()
  const entity = useStore((s) => s.entities.find((e) => e.id === id))
  if (!entity)
    return (
      <div className="screen">
        <Empty>
          That record doesn't exist (anymore). <Link to="/library">Back to the Library</Link>
        </Empty>
      </div>
    )
  return <Detail key={entity.id} entity={entity} />
}

function Detail({ entity }: { entity: Entity }) {
  const types = useStore((s) => s.types)
  const updateEntity = useStore((s) => s.updateEntity)
  const setField = useStore((s) => s.setField)
  const deleteEntity = useStore((s) => s.deleteEntity)
  const toggleTask = useStore((s) => s.toggleTask)
  const nav = useNavigate()
  const t = typeOf(types, entity.typeId)
  const look = lookOf(types, entity)
  const [editing, setEditing] = useState(false)
  const [styling, setStyling] = useState(false)

  const fields = t.fields.filter((f) => !f.system && !f.hidden)

  return (
    <div className="screen detail">
      <div className="crumbs">
        <Link to={`/library?chip=type:${t.id}`}>
          {t.icon} {t.plural}
        </Link>
      </div>
      <header className="detail-head">
        {entity.typeId === 'task' && (
          <input
            type="checkbox"
            className="task-check big"
            checked={!!entity.fields.done}
            onChange={() => toggleTask(entity.id)}
          />
        )}
        <button
          className="detail-icon icon-pick"
          style={{ '--c': look.color } as CSSProperties}
          onClick={() => setStyling(true)}
          title="Change icon & color"
          aria-label={`Icon & color for ${entity.title}`}
        >
          {look.icon}
          <span className="icon-pick-badge" aria-hidden>
            ✎
          </span>
        </button>
        {isNote(entity) ? (
          <textarea
            className="detail-title note-title"
            rows={Math.min(12, Math.max(2, entity.title.split('\n').length))}
            value={entity.title}
            aria-label="Note"
            onChange={(e) => updateEntity(entity.id, { title: e.target.value })}
          />
        ) : (
          <input
            className="detail-title"
            value={entity.title}
            onChange={(e) => updateEntity(entity.id, { title: e.target.value })}
          />
        )}
        <TypeBadge typeId={entity.typeId} />
        <SpacePicker value={spaceOf(entity)} onChange={(space) => updateEntity(entity.id, { space })} label="Move to space" />
        <button
          className="btn danger ghost small"
          onClick={() => {
            if (confirm(isNote(entity) ? 'Delete this note?' : `Delete “${entity.title}”? Its notes and links will be removed too.`)) {
              deleteEntity(entity.id)
              nav('/library')
            }
          }}
        >
          Delete
        </button>
      </header>

      <ReachButtons fields={entity.fields} defs={fields} entityId={entity.id} />
      {entity.typeId === 'task' && <TaskSchedule task={entity} />}
      {isNote(entity) && <NoteHead note={entity} />}
      {styling && <AppearancePicker entity={entity} onClose={() => setStyling(false)} />}

      <div className="detail-cols">
        <div className="detail-main">
          {entity.typeId === 'goal' && (
            <section className="card">
              <h3>Progress</h3>
              <GoalWidget goal={entity} hideHead />
              <details className="goal-config">
                <summary>Goal settings</summary>
                <GoalSettings goal={entity} />
              </details>
              <GoalLogList goal={entity} />
            </section>
          )}

          {fields.length > 0 && (
            <section className="card">
              <h3>
                Details
                <button className="link-btn small" onClick={() => setEditing(!editing)}>
                  {editing ? 'Done' : 'Edit'}
                </button>
              </h3>
              <dl className="fields">
                {!editing && fields.every((f) => isBlank(entity.fields[f.key])) && (
                  <button className="link-btn" onClick={() => setEditing(true)}>
                    ＋ Add details
                  </button>
                )}
                {fields.filter((f) => editing || !isBlank(entity.fields[f.key])).map((f) => (
                  <div key={f.key} className="field-row">
                    <dt>{f.label}</dt>
                    <dd>
                      {editing ? (
                        <FieldInput def={f} value={entity.fields[f.key]} onChange={(v) => setField(entity.id, f.key, v)} />
                      ) : (
                        <FieldDisplay def={f} value={entity.fields[f.key]} />
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {!isNote(entity) && <Notes entity={entity} />}
        </div>

        <div className="detail-side">
          <Linked entity={entity} />
          {entity.typeId !== 'task' && !isNote(entity) && <LinkedTasks entity={entity} />}
          {!isNote(entity) && <Timeline entity={entity} />}
        </div>
      </div>
    </div>
  )
}

function Notes({ entity }: { entity: Entity }) {
  const entities = useStore((s) => s.entities)
  const links = useStore((s) => s.links)
  const notes = notesOf(entities, links, entity.id)
  return (
    <section className="card">
      <h3>Notes</h3>
      <NoteComposer
        key={entity.id}
        links={[entity.id]}
        space={spaceOf(entity)}
        placeholder={entity.typeId === 'person' ? 'Gift ideas, kids’ names, what you talked about…' : 'Add a note…'}
      />
      <NoteList notes={notes} context={entity.id} />
    </section>
  )
}

/** A note's own page: when it's about and whether it's pinned. */
function NoteHead({ note }: { note: Entity }) {
  const setField = useStore((s) => s.setField)
  const at = noteAt(note)
  return (
    <div className="task-schedule">
      <label className="note-when">
        When
        <input
          type="datetime-local"
          value={format(at, "yyyy-MM-dd'T'HH:mm")}
          onChange={(e) => e.target.value && setField(note.id, 'at', new Date(e.target.value).toISOString())}
        />
      </label>
      <Link className="small" to={`/planner?d=${format(at, 'yyyy-MM-dd')}`}>
        View day →
      </Link>
      <button className="btn small" onClick={() => setField(note.id, 'pinned', !note.fields.pinned)}>
        {note.fields.pinned ? '📌 Unpin' : 'Pin'}
      </button>
    </div>
  )
}

function Linked({ entity }: { entity: Entity }) {
  const links = useStore((s) => s.links)
  const entities = useStore((s) => s.entities)
  const types = useStore((s) => s.types)
  const link = useStore((s) => s.link)
  const unlink = useStore((s) => s.unlink)
  const ids = linkedIds(links, entity.id)
  const linked = ids
    .map((id) => entities.find((e) => e.id === id))
    .filter((e): e is Entity => !!e && (entity.typeId === 'task' || isNote(entity) || e.typeId !== 'task') && (isNote(entity) || !isNote(e)))

  const groups = useMemo(() => {
    const m = new Map<string, Entity[]>()
    for (const e of linked) m.set(e.typeId, [...(m.get(e.typeId) ?? []), e])
    return [...m.entries()]
  }, [linked])

  return (
    <section className="card">
      <h3>Linked</h3>
      {groups.map(([typeId, list]) => (
        <div key={typeId} className="link-group">
          <div className="label">{typeOf(types, typeId).plural}</div>
          <div className="chips">
            {list.map((e) => (
              <EntityChip key={e.id} entity={e} onRemove={() => unlink(entity.id, e.id)} />
            ))}
          </div>
        </div>
      ))}
      <EntityPicker exclude={[entity.id, ...ids]} onPick={(id) => link(entity.id, id)} />
    </section>
  )
}

function LinkedTasks({ entity }: { entity: Entity }) {
  const links = useStore((s) => s.links)
  const entities = useStore((s) => s.entities)
  const createEntity = useStore((s) => s.createEntity)
  const link = useStore((s) => s.link)
  const [title, setTitle] = useState('')
  const today = () => format(new Date(), 'yyyy-MM-dd')
  // every task is due some day: today unless you pick another
  const [due, setDue] = useState(today)
  const [taskSpace, setTaskSpace] = useState(spaceOf(entity))
  const ids = new Set(linkedIds(links, entity.id))
  const tasks = entities
    .filter((e) => e.typeId === 'task' && ids.has(e.id))
    .sort(
      (a, b) =>
        Number(!!a.fields.done) - Number(!!b.fields.done) ||
        String(a.fields.due ?? '9').localeCompare(String(b.fields.due ?? '9')),
    )
  return (
    <section className="card">
      <h3>
        Tasks <span className="muted small">{tasks.filter((t) => !t.fields.done).length} open</span>
      </h3>
      <form
        className="quick-add stacked"
        onSubmit={(e) => {
          e.preventDefault()
          if (!title.trim()) return
          const t = createEntity('task', title.trim(), { done: false, due: due || null, priority: 'Normal' }, { space: taskSpace })
          link(t.id, entity.id)
          setTitle('')
          setDue(today())
        }}
      >
        <input placeholder="Add a linked task…" value={title} onChange={(e) => setTitle(e.target.value)} />
        <div className="quick-add-actions">
          <SpacePicker value={taskSpace} onChange={setTaskSpace} label="Save task in" compact remember />
          <DateButton value={due} onChange={(v) => v && setDue(v)} placeholder="Due" label="Due date" />
          <span className="spacer" />
          <button className="btn primary small" disabled={!title.trim()}>
            Add task
          </button>
        </div>
      </form>
      {tasks.length ? tasks.map((t) => <TaskRow key={t.id} task={t} hideLinked={entity.id} />) : <Empty>No tasks.</Empty>}
    </section>
  )
}

function Timeline({ entity }: { entity: Entity }) {
  const events = useOccurrences()
  const kinds = useStore((s) => s.eventKinds)
  const tags = useStore((s) => s.tags)
  const [editing, setEditing] = useState<EditTarget | null>(null)
  const [openNote, setOpenNote] = useState<string | null>(null)
  const entities = useStore((s) => s.entities)
  const links = useStore((s) => s.links)
  const notes = notesOf(entities, links, entity.id)
  const mine = events
    .filter((e) => e.entityIds.includes(entity.id) && !isCheckin(e, kinds))
    .sort((a, b) => b.start.localeCompare(a.start))
  // a repeating event would fill the list: the next few are enough
  const upcoming = mine.filter((e) => isFuture(new Date(e.end))).reverse().slice(0, 8)
  const past = mine.filter((e) => !isFuture(new Date(e.end)))
  // notes go in among the past events, by when they're about
  const pastItems = [
    ...past.map((ev) => ({ t: new Date(ev.start).getTime(), ev })),
    ...notes.filter((n) => !isFuture(noteAt(n))).map((n) => ({ t: noteAt(n).getTime(), note: n })),
  ].sort((a, b) => b.t - a.t)
  const noteItem = (n: Entity) => (
    <li key={n.id} className="tl-note">
      <button className="tl-item" onClick={() => setOpenNote(n.id)}>
        <span className="tl-date">
          <strong>{format(noteAt(n), 'd')}</strong>
          {format(noteAt(n), 'MMM')}
        </span>
        <span className="tl-body">
          <span className="tl-title">📝 {noteLine(n)}</span>
          <span className="muted small">Note · {format(noteAt(n), 'EEE h:mm a')}</span>
        </span>
      </button>
    </li>
  )
  const summary = outcomeSummary(past, kinds)
  const lastHappened = past.find((e) => eventStatus(e, kinds) === 'happened')

  const item = (ev: CalEvent) => {
    const k = kindOf(kinds, ev.kind)
    const st = eventStatus(ev, kinds)
    const shown = ev.outcome || st === 'awaiting'
    return (
    <li key={ev.id} className={'st-' + st}>
      <button className="tl-item" onClick={() => setEditing(eventTarget(ev))}>
        <span className="tl-date">
          <strong>{format(new Date(ev.start), 'd')}</strong>
          {format(new Date(ev.start), 'MMM')}
        </span>
        <span className="tl-body">
          <span className="tl-title">
            {k && <span aria-hidden>{k.icon} </span>}
            {ev.title}
            {shown && (
              <span className={'tl-outcome ' + st}>
                {OUTCOME_LABEL[st]}
                {ev.outcomeBy ? ` by ${ev.outcomeBy}` : ''}
                {ev.outcomeNote ? ` · ${ev.outcomeNote}` : ''}
              </span>
            )}
          </span>
          <span className="muted small">
            {ev.allDay ? 'All day' : format(new Date(ev.start), 'EEE h:mm a')}
            {ev.location && ` · ${ev.location}`}
            {k && kindSummary(k.fields, ev.fields, tags)}
          </span>
          {ev.description && <span className="small pre">{ev.description}</span>}
        </span>
      </button>
    </li>
    )
  }

  return (
    <section className="card">
      <h3>
        Timeline
        <button
          className="btn small"
          onClick={() => setEditing(draftTarget(startOfHour(addHours(new Date(), 1)), 60, [entity.id]))}
        >
          ＋ Schedule
        </button>
      </h3>
      {mine.length === 0 && pastItems.length === 0 && <Empty>No events yet. Schedule time to build a history.</Empty>}
      {upcoming.length > 0 && (
        <>
          <div className="label">Upcoming</div>
          <ul className="timeline-list">{upcoming.map(item)}</ul>
        </>
      )}
      {pastItems.length > 0 && (
        <>
          <div className="label">
            Past
            {lastHappened ? ` · last met ${formatDistanceToNow(new Date(lastHappened.start), { addSuffix: true })}` : ''}
            {summary ? ` · ${summary}` : ''}
          </div>
          <ul className="timeline-list">{pastItems.map((x) => ('note' in x ? noteItem(x.note!) : item(x.ev!)))}</ul>
        </>
      )}
      {editing && <PlanItemEditor target={editing} onClose={() => setEditing(null)} />}
      {openNote && <NoteModal id={openNote} onClose={() => setOpenNote(null)} />}
    </section>
  )
}

/** A check-in goal's history: every check-in of its kind, newest first; add one for any day. */
function GoalLogList({ goal }: { goal: Entity }) {
  const events = useStore((s) => s.events)
  const kinds = useStore((s) => s.eventKinds)
  const del = useStore((s) => s.deleteEvent)
  const checkIn = useStore((s) => s.checkIn)
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'))
  const [val, setVal] = useState('')
  const [note, setNote] = useState('')
  const cfg = goalConfig(goal)
  if (cfg.source !== 'kind' || !isCheckinKind(kinds, cfg.kindId)) return null
  const field = cfg.measure === 'count' ? undefined : cfg.measure
  const mine = events.filter((e) => e.kind === cfg.kindId).sort((a, b) => b.start.localeCompare(a.start))
  return (
    <details className="goal-config">
      <summary>Check-in history ({mine.length})</summary>
      <form
        className="log-entry"
        onSubmit={(e) => {
          e.preventDefault()
          if (field && !val) return
          checkIn(cfg.kindId, { value: field ? Number(val) : undefined, field, date, note: note || undefined, space: spaceOf(goal) })
          setVal('')
          setNote('')
        }}
      >
        <DateButton value={date} onChange={(v) => v && setDate(v)} label="Check-in date" />
        {field ? <input type="number" step="any" placeholder="Amount" value={val} onChange={(e) => setVal(e.target.value)} /> : <span />}
        <input placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        <button className="btn small primary">Add</button>
      </form>
      <ul className="plain-list log-list">
        {mine.slice(0, 50).map((l) => (
          <li key={l.id}>
            <span>{format(new Date(l.start), 'EEE MMM d')}</span>
            <strong>{field ? checkinValue(l, field) : '✓'}</strong>
            <span className="muted small">{l.description}</span>
            <button className="link-btn small danger" onClick={() => del(l.id)} aria-label="Delete check-in">
              ✕
            </button>
          </li>
        ))}
      </ul>
    </details>
  )
}

const isBlank = (v: FieldValue) => isBlankValue(v)

function TaskSchedule({ task }: { task: Entity }) {
  const [editing, setEditing] = useState<EditTarget | null>(null)
  const times = taskTimes(task)
  const due = task.fields.due ? String(task.fields.due) : null
  return (
    <div className="task-schedule">
      <span>
        {times ? (
          <>
            🕒 {format(times.start, 'EEE, MMM d · h:mm')}–{format(times.end, 'h:mm a')}
          </>
        ) : due ? (
          <>📅 {format(new Date(due + 'T12:00:00'), 'EEE, MMM d')} · any time</>
        ) : (
          <span className="muted">Not scheduled</span>
        )}
      </span>
      {(times || due) && (
        <Link className="small" to={`/planner?d=${times ? format(times.start, 'yyyy-MM-dd') : due}`}>
          View day →
        </Link>
      )}
      <button className="btn small" onClick={() => setEditing(taskTarget(task))}>
        {times ? 'Change time' : 'Schedule'}
      </button>
      {editing && <PlanItemEditor target={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

/** " · Run · 3.1 mi"-style summary of an event's kind fields. */
function kindSummary(defs: FieldDef[], values: Record<string, FieldValue> | undefined, tags: Tag[]) {
  if (!values) return ''
  const parts = defs
    .map((f) => {
      const t = fieldText(values[f.key], tags)
      if (!t || f.type !== 'number') return t
      // "Distance (mi)" → "3.1 mi"; "Calories" → "500 calories"
      const unit = f.label.match(/\(([^)]+)\)\s*$/)?.[1] ?? f.label.toLowerCase()
      return `${t} ${unit}`
    })
    .filter(Boolean)
  return parts.length ? ' · ' + parts.join(' · ') : ''
}
