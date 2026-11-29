import { differenceInCalendarDays, format, isToday, parseISO, startOfDay, endOfDay, addDays } from 'date-fns'
import { useEffect, useState, type CSSProperties } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { PlanItemEditor, eventTarget, taskTarget, type EditTarget } from '../components/EventEditor'
import { NoteList } from '../components/Notes'
import { DeviceOnlyPrompt } from '../components/Spaces'
import { TaskRow } from '../components/TaskRow'
import { Empty } from '../components/ui'
import { lookOf, spaceOf, useOccurrences, useStore } from '../store'
import type { CalEvent, Entity } from '../types'
import { eventStatus, kindOf } from '../lib/outcomes'
import { routineState } from '../lib/routines'
import { upcomingOccasions, yearsLabel } from '../lib/occasions'
import { isNote, noteAt } from '../lib/notes'

/**
 * Today: the home screen, always about now (never the day picked in the Planner). Capture a note or
 * a task, what's to do, today's check-ins, events waiting for an answer, what's coming up and
 * today's notes. Old links to "/?d=…" or "/?event=…" (calendar entries) open the Planner.
 */
export function Today() {
  const { search } = useLocation()
  const params = new URLSearchParams(search)
  if (params.get('d') || params.get('event')) return <Navigate to={'/planner' + search} replace />
  return <TodayScreen />
}

function TodayScreen() {
  const entities = useStore((s) => s.entities)
  const events = useStore((s) => s.events)
  const [editing, setEditing] = useState<EditTarget | null>(null)
  // keep "now" fresh (overdue, "Did these happen?") while the screen stays open
  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000)
    return () => clearInterval(t)
  }, [])
  return (
    <div className="screen today">
      <header className="screen-head today-head">
        <h1>Today</h1>
        <span className="muted">{format(now, 'EEEE, MMMM d')}</span>
      </header>
      {entities.length === 0 && events.length === 0 && <Welcome />}
      <DeviceOnlyPrompt />
      <RoutinesDue />
      <div className="today-cols">
        <div className="today-col">
          <Capture />
          <ToDo onOpen={(t) => setEditing(taskTarget(t))} />
          <TodayNotes />
        </div>
        <div className="today-col">
          <DayCheckins day={now} />
          <DidItHappen now={now} onOpen={(ev) => setEditing(eventTarget(ev))} />
          <ComingUp />
        </div>
      </div>
      {editing && <PlanItemEditor target={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

/** One box for whatever comes to mind: a note (now) or a task (due today). */
function Capture() {
  const addNote = useStore((s) => s.addNote)
  const createEntity = useStore((s) => s.createEntity)
  const [mode, setMode] = useState<'note' | 'task'>('note')
  const [text, setText] = useState('')
  const add = () => {
    const t = text.trim()
    if (!t) return
    if (mode === 'task') createEntity('task', t, { done: false, due: format(new Date(), 'yyyy-MM-dd'), priority: 'Normal' })
    else addNote(t)
    setText('')
  }
  return (
    <form
      className="card capture"
      onSubmit={(e) => {
        e.preventDefault()
        add()
      }}
    >
      <textarea
        rows={mode === 'note' ? 2 : 1}
        value={text}
        aria-label={mode === 'note' ? 'New note' : 'New task'}
        placeholder={mode === 'note' ? 'A thought, a plan, who to reach out to…' : 'What needs doing today?'}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // Enter adds; Shift+Enter is a new line in a note
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            add()
          }
        }}
      />
      <div className="row capture-actions">
        <div className="seg capture-mode" role="radiogroup" aria-label="Add as">
          <button type="button" role="radio" aria-checked={mode === 'note'} className={mode === 'note' ? 'sel' : ''} onClick={() => setMode('note')}>
            📝 Note
          </button>
          <button type="button" role="radio" aria-checked={mode === 'task'} className={mode === 'task' ? 'sel' : ''} onClick={() => setMode('task')}>
            ☑️ Task
          </button>
        </div>
        <span className="spacer" />
        <button className="btn primary small" disabled={!text.trim()}>
          {mode === 'note' ? 'Add note' : 'Add task'}
        </button>
      </div>
    </form>
  )
}

/** Today's tasks: due today or still open from before, then the ones ticked off today. */
function ToDo({ onOpen }: { onOpen: (t: Entity) => void }) {
  const entities = useStore((s) => s.entities)
  const key = format(new Date(), 'yyyy-MM-dd')
  const tasks = entities
    .filter((t) => {
      if (t.typeId !== 'task') return false
      const due = String(t.fields.due ?? '')
      if (!t.fields.done) return !!due && due <= key
      // ticked off today, unless it's since been moved to a later day
      return !!t.fields.completedAt && isToday(new Date(String(t.fields.completedAt))) && due <= key
    })
    .sort(
      (a, b) =>
        Number(!!a.fields.done) - Number(!!b.fields.done) ||
        String(a.fields.due).localeCompare(String(b.fields.due)) ||
        String(a.fields.start ?? '~').localeCompare(String(b.fields.start ?? '~')),
    )
  const open = tasks.filter((t) => !t.fields.done).length
  return (
    <section className="card">
      <h3>
        To do <span className="muted small">{open ? `${open} open` : ''}</span>
      </h3>
      {tasks.length ? tasks.map((t) => <TaskRow key={t.id} task={t} onOpen={onOpen} />) : <Empty>Nothing due today. 🌤</Empty>}
    </section>
  )
}

/** What you've jotted down today, newest first. */
function TodayNotes() {
  const entities = useStore((s) => s.entities)
  const from = startOfDay(new Date()).getTime()
  const to = endOfDay(new Date()).getTime()
  const notes = entities
    .filter((e) => isNote(e) && noteAt(e).getTime() >= from && noteAt(e).getTime() <= to)
    .sort((a, b) => noteAt(b).getTime() - noteAt(a).getTime())
  if (!notes.length) return null
  return (
    <section className="card">
      <h3>Today’s notes</h3>
      <NoteList notes={notes} />
    </section>
  )
}

/** Past events whose kind needs an answer: one tap each. */
function DidItHappen({ now, onOpen }: { now: Date; onOpen: (ev: CalEvent) => void }) {
  const events = useOccurrences()
  const kinds = useStore((s) => s.eventKinds)
  const upsertEvent = useStore((s) => s.upsertEvent)
  const since = addDays(now, -14).getTime()
  const waiting = events
    .filter((e) => Date.parse(e.start) >= since && eventStatus(e, kinds, now.getTime()) === 'awaiting')
    .sort((a, b) => a.start.localeCompare(b.start))
  if (!waiting.length) return null
  const set = (ev: CalEvent, outcome: CalEvent['outcome']) => upsertEvent({ ...ev, outcome })
  return (
    <section className="card did-it">
      <h3>
        Did these happen? <span className="muted small">{waiting.length}</span>
      </h3>
      <ul className="plain-list">
        {waiting.map((ev) => {
          const k = kindOf(kinds, ev.kind)
          return (
            <li key={ev.id} className="did-row">
              <button className="link-btn did-what" onClick={() => onOpen(ev)}>
                {k?.icon} {ev.title}
                <span className="muted small"> · {format(new Date(ev.start), isToday(new Date(ev.start)) ? 'h:mm a' : 'EEE MMM d')}</span>
              </button>
              <span className="did-actions">
                <button className="btn small" onClick={() => set(ev, 'happened')} aria-label={`${ev.title} happened`}>
                  ✅
                </button>
                <button className="btn small ghost" onClick={() => set(ev, 'missed')} aria-label={`${ev.title} didn't happen`}>
                  ✕
                </button>
              </span>
            </li>
          )
        })}
      </ul>
      <p className="muted small">✕ marks it missed; open it to say it was cancelled, why, or to reschedule.</p>
    </section>
  )
}



/** Milestones in the next few weeks, counted from today: birthdays and special days, deadlines. */
function ComingUp() {
  const day = startOfDay(new Date())
  const entities = useStore((s) => s.entities)
  const types = useStore((s) => s.types)
  const items: { e: Entity; label: string; days: number }[] = []
  for (const o of upcomingOccasions(entities, types, day, 30))
    items.push({ e: o.entity, label: `${o.icon} ${o.birthday ? 'Birthday' : o.text}${yearsLabel(o) ? ` (${yearsLabel(o)})` : ''}`, days: o.days })
  for (const e of entities) {
    if (e.typeId === 'project' && e.fields.dueDate && e.fields.status !== 'Done') {
      const days = differenceInCalendarDays(parseISO(String(e.fields.dueDate)), day)
      if (days >= 0 && days <= 30) items.push({ e, label: '📁 Due', days })
    }
  }
  items.sort((a, b) => a.days - b.days)
  if (!items.length) return null
  return (
    <section className="card">
      <h3>Coming up</h3>
      <ul className="plain-list">
        {items.map(({ e, label, days }) => (
          <li key={e.id + label}>
            <Link to={`/entities/${e.id}`}>
              {lookOf(types, e).icon} {e.title}
            </Link>
            <span className="muted small">
              {' '}
              {label} {days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}



/** Routines whose time has come this period (and aren't finished). */
function RoutinesDue() {
  const routines = useStore((s) => s.routines)
  const sessions = useStore((s) => s.sessions)
  const due = routines
    .map((r) => ({ r, st: routineState(r, sessions) }))
    .filter(({ st }) => st.state === 'due' || st.state === 'inProgress')
  if (!due.length) return null
  return (
    <div className="routines-due">
      {due.map(({ r, st }) => (
        <Link key={r.id} to={`/routines/${r.id}`} className="routine-due" style={{ '--c': r.color } as CSSProperties}>
          <span aria-hidden>{r.icon}</span>
          <span className="grow">
            <b>{r.name}</b>{' '}
            <span className="muted small">{st.state === 'inProgress' ? `· step ${(st.session?.step ?? 0) + 1} of ${r.steps.length}` : '· time to plan'}</span>
          </span>
          <span className="btn small primary">{st.state === 'inProgress' ? 'Resume' : 'Start'}</span>
        </Link>
      ))}
    </div>
  )
}



/** First run: nothing here yet. */
function Welcome() {
  const setDemo = useStore((s) => s.setDemo)
  const google = useStore((s) => s.spaces.some((x) => x.kind === 'google'))
  return (
    <section className="card welcome">
      <h3>Welcome to Casebook</h3>
      <p className="muted small">
        Jot a note or a task above, plan your days in the Planner, and keep people and projects in the Library.
        {google ? ' Records from your Google spaces appear here once they sync.' : ' Add a Google account in Settings to sync across devices and get reminders.'}
      </p>
      <div className="row">
        <button className="btn" onClick={() => setDemo(true)}>
          Try it with demo data
        </button>
        {!google && (
          <Link className="btn ghost" to="/settings">
            Settings
          </Link>
        )}
      </div>
      <p className="muted small">Demo records stay on this device; turn them off any time in Settings → Your data.</p>
    </section>
  )
}



/**
 * The day's check-ins, one row per check-in kind: what you've logged and a ＋1. Logging for another
 * day puts the check-in at noon that day.
 */
function DayCheckins({ day }: { day: Date }) {
  const kinds = useStore((s) => s.eventKinds).filter((k) => k.checkin)
  const events = useStore((s) => s.events)
  const entities = useStore((s) => s.entities)
  const checkIn = useStore((s) => s.checkIn)
  if (!kinds.length) return null
  const from = startOfDay(day).getTime()
  const to = endOfDay(day).getTime()
  return (
    <section className="card day-checkins">
      <h3>Check-ins</h3>
      <ul className="plain-list">
        {kinds.map((k) => {
          const field = k.fields.find((f) => f.type === 'number')
          const today = events.filter((e) => e.kind === k.id && Date.parse(e.start) >= from && Date.parse(e.start) <= to)
          const total = field ? today.reduce((n, e) => n + (Number(e.fields?.[field.key]) || 0), 0) : today.length
          // a goal's own kind goes in that goal's space
          const goal = entities.find((g) => g.typeId === 'goal' && g.fields.kindId === k.id)
          return (
            <li key={k.id} className="checkin-row" style={{ '--c': k.color } as CSSProperties}>
              <span className="checkin-icon" aria-hidden>
                {k.icon}
              </span>
              <span className="checkin-name">{k.name}</span>
              <span className="checkin-total">
                {total}
                {field ? <span className="muted small"> {field.label.toLowerCase()}</span> : <span className="muted small">×</span>}
              </span>
              <button
                className="btn small"
                aria-label={`Log 1 for ${k.name}`}
                onClick={() => checkIn(k.id, { value: 1, field: field?.key, date: format(day, 'yyyy-MM-dd'), ...(goal ? { space: spaceOf(goal) } : {}) })}
              >
                ＋1
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
