import {
  addDays,
  differenceInCalendarDays,
  endOfDay,
  format,
  isSameDay,
  isToday,
  parseISO,
  setYear,
  startOfDay,
  startOfWeek,
} from 'date-fns'
import { useEffect, useMemo, useRef, useState, type MouseEvent, type TouchEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { EventEditor, newEventDraft } from '../components/EventEditor'
import { useGoalStats } from '../components/GoalWidget'
import { TaskRow } from '../components/TaskRow'
import { Empty } from '../components/ui'
import { WEEK_OPTS } from '../lib/goals'
import { typeOf, useStore } from '../store'
import type { CalEvent, Entity } from '../types'

const HOUR_PX = 52

interface Placed {
  ev: CalEvent
  top: number
  height: number
  col: number
  cols: number
}

/** Lay out overlapping events side by side. */
function layout(events: CalEvent[], day: Date): Placed[] {
  const dayStart = startOfDay(day).getTime()
  const items = events
    .map((ev) => {
      const s = Math.max(new Date(ev.start).getTime(), dayStart)
      const e = Math.min(new Date(ev.end).getTime(), endOfDay(day).getTime())
      return { ev, s, e: Math.max(e, s + 15 * 60000) }
    })
    .sort((a, b) => a.s - b.s || b.e - a.e)

  const out: Placed[] = []
  let cluster: { item: (typeof items)[0]; col: number }[] = []
  let clusterEnd = -1
  const flush = () => {
    const cols = Math.max(1, ...cluster.map((c) => c.col + 1))
    for (const c of cluster)
      out.push({
        ev: c.item.ev,
        top: ((c.item.s - dayStart) / 3600000) * HOUR_PX,
        height: Math.max(((c.item.e - c.item.s) / 3600000) * HOUR_PX - 2, 20),
        col: c.col,
        cols,
      })
    cluster = []
  }
  for (const it of items) {
    if (it.s >= clusterEnd && cluster.length) flush()
    const used = new Set(cluster.filter((c) => c.item.e > it.s).map((c) => c.col))
    let col = 0
    while (used.has(col)) col++
    cluster.push({ item: it, col })
    clusterEnd = Math.max(clusterEnd, it.e)
  }
  if (cluster.length) flush()
  return out
}

export function Planner() {
  const [params, setParams] = useSearchParams()
  const day = params.get('d') ? parseISO(params.get('d')!) : startOfDay(new Date())
  const dayKey = format(day, 'yyyy-MM-dd')
  const setDay = (d: Date) => setParams({ d: format(d, 'yyyy-MM-dd') }, { replace: true })

  const events = useStore((s) => s.events)
  const entities = useStore((s) => s.entities)
  const types = useStore((s) => s.types)
  const dayNotes = useStore((s) => s.dayNotes)
  const setDayNote = useStore((s) => s.setDayNote)
  const [editing, setEditing] = useState<CalEvent | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  const dayEvents = useMemo(
    () =>
      events.filter((e) => new Date(e.start) <= endOfDay(day) && new Date(e.end) >= startOfDay(day)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [events, dayKey],
  )
  const allDay = dayEvents.filter((e) => e.allDay)
  const timed = useMemo(() => layout(dayEvents.filter((e) => !e.allDay), day), [dayEvents]) // eslint-disable-line

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: HOUR_PX * 6.5 })
  }, [])

  const weekStart = startOfWeek(day, WEEK_OPTS)
  const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const countOn = (d: Date) =>
    events.filter((e) => isSameDay(new Date(e.start), d)).length

  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000)
    return () => clearInterval(t)
  }, [])

  const onGridClick = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('.event')) return
    const rect = e.currentTarget.getBoundingClientRect()
    const y = e.clientY - rect.top
    const halfHours = Math.floor(y / (HOUR_PX / 2))
    const start = new Date(startOfDay(day).getTime() + halfHours * 30 * 60000)
    setEditing(newEventDraft(start))
  }

  const entityById = (id: string) => entities.find((x) => x.id === id)

  const [tab, setTab] = useState<'schedule' | 'day'>('schedule')
  const openTasks = entities.filter(
    (t) => t.typeId === 'task' && !t.fields.done && t.fields.due && (t.fields.due === dayKey || (isToday(day) && String(t.fields.due) < dayKey)),
  ).length

  // swipe horizontally to move between days
  const touch = useRef<{ x: number; y: number } | null>(null)
  const onTouchStart = (e: TouchEvent) => {
    const t = e.touches[0]
    touch.current = { x: t.clientX, y: t.clientY }
  }
  const onTouchEnd = (e: TouchEvent) => {
    if (!touch.current) return
    const t = e.changedTouches[0]
    const dx = t.clientX - touch.current.x
    const dy = t.clientY - touch.current.y
    touch.current = null
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 2) setDay(addDays(day, dx < 0 ? 1 : -1))
  }

  return (
    <div className="screen planner">
      <header className="planner-head">
        <div className="planner-title">
          <h1>{format(day, 'EEEE')}</h1>
          <div className="muted">{format(day, 'MMMM d, yyyy')}</div>
        </div>
        <div className="planner-controls">
          <button className="btn ghost" onClick={() => setDay(addDays(day, -1))} aria-label="Previous day">
            ‹
          </button>
          <button className="btn" onClick={() => setDay(startOfDay(new Date()))} disabled={isToday(day)}>
            Today
          </button>
          <button className="btn ghost" onClick={() => setDay(addDays(day, 1))} aria-label="Next day">
            ›
          </button>
          <label className="date-jump btn" title="Jump to date">
            <span aria-hidden>📅</span>
            <span className="date-jump-text">{format(day, 'MMM d, yyyy')}</span>
            <input
              type="date"
              aria-label="Jump to date"
              value={dayKey}
              onChange={(e) => e.target.value && setDay(parseISO(e.target.value))}
            />
          </label>
          <span className="spacer" />
          <button
            className="btn primary"
            aria-label="New event"
            onClick={() => {
              const start = new Date(day)
              const h = isToday(day) ? new Date().getHours() + 1 : 9
              start.setHours(h, 0, 0, 0)
              setEditing(newEventDraft(start))
            }}
          >
            ＋ Event
          </button>
        </div>
      </header>

      <div className="week-strip">
        {week.map((d) => (
          <button
            key={d.toISOString()}
            className={'wk-day' + (isSameDay(d, day) ? ' sel' : '') + (isToday(d) ? ' today' : '')}
            onClick={() => setDay(d)}
          >
            <span className="wk-dow">{format(d, 'EEE')}</span>
            <span className="wk-num">{format(d, 'd')}</span>
            <span className="wk-dots">
              {Array.from({ length: Math.min(countOn(d), 4) }, (_, i) => (
                <i key={i} />
              ))}
            </span>
          </button>
        ))}
      </div>

      <div className="seg" role="tablist">
        <button role="tab" aria-selected={tab === 'schedule'} className={tab === 'schedule' ? 'sel' : ''} onClick={() => setTab('schedule')}>
          Schedule
          {dayEvents.length > 0 && <span className="badge">{dayEvents.length}</span>}
        </button>
        <button role="tab" aria-selected={tab === 'day'} className={tab === 'day' ? 'sel' : ''} onClick={() => setTab('day')}>
          Tasks &amp; plan
          {openTasks > 0 && <span className="badge">{openTasks}</span>}
        </button>
      </div>

      <div className="planner-body" data-tab={tab} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <section className="timeline-card card">
          {allDay.length > 0 && (
            <div className="all-day">
              {allDay.map((ev) => (
                <button key={ev.id} className="all-day-ev" onClick={() => setEditing(ev)}>
                  {ev.title}
                </button>
              ))}
            </div>
          )}
          <div className="timeline-scroll" ref={scrollRef}>
            <div className="timeline" style={{ height: HOUR_PX * 24 }}>
              <div className="hours">
                {Array.from({ length: 24 }, (_, h) => (
                  <div key={h} className="hour-label" style={{ top: h * HOUR_PX }}>
                    {h === 0 ? '' : format(new Date(2000, 0, 1, h), 'h a')}
                  </div>
                ))}
              </div>
              <div className="grid" onClick={onGridClick}>
                {Array.from({ length: 24 }, (_, h) => (
                  <div key={h} className="hour-line" style={{ top: h * HOUR_PX }} />
                ))}
                {isToday(day) && (
                  <div
                    className="now-line"
                    style={{ top: ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR_PX }}
                  />
                )}
                {timed.map(({ ev, top, height, col, cols }) => {
                  const linked = ev.entityIds.map(entityById).filter((x): x is Entity => !!x)
                  const color = linked[0] ? typeOf(types, linked[0].typeId).color : 'var(--accent)'
                  return (
                    <button
                      key={ev.id}
                      className={'event' + (height < 40 ? ' short' : '')}
                      style={{
                        top,
                        height,
                        left: `calc(${(col / cols) * 100}% + 2px)`,
                        width: `calc(${100 / cols}% - 4px)`,
                        ['--c' as string]: color,
                      }}
                      onClick={() => setEditing(ev)}
                    >
                      <span className="ev-title">{ev.title}</span>
                      <span className="ev-time">
                        {format(new Date(ev.start), 'h:mm')}–{format(new Date(ev.end), 'h:mm a')}
                        {ev.location && ` · ${ev.location}`}
                      </span>
                      {linked.length > 0 && height >= 56 && (
                        <span className="ev-links">
                          {linked.map((l) => (
                            <span key={l.id}>
                              {typeOf(types, l.typeId).icon} {l.title}
                            </span>
                          ))}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </section>

        <aside className="planner-side">
          <section className="card">
            <h3>Plan for the day</h3>
            <textarea
              className="day-note"
              rows={3}
              placeholder="Priorities, intentions, who to reach out to…"
              value={dayNotes[dayKey] ?? ''}
              onChange={(e) => setDayNote(dayKey, e.target.value)}
            />
          </section>
          <DayTasks day={day} />
          <ComingUp day={day} />
          <GoalsGlance />
        </aside>
      </div>

      {editing && <EventEditor event={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function DayTasks({ day }: { day: Date }) {
  const entities = useStore((s) => s.entities)
  const createEntity = useStore((s) => s.createEntity)
  const [title, setTitle] = useState('')
  const key = format(day, 'yyyy-MM-dd')
  const viewingToday = isToday(day)

  const tasks = entities
    .filter((e) => e.typeId === 'task')
    .filter((t) => {
      const due = t.fields.due as string | undefined
      if (due === key) return true
      // when looking at today, also surface overdue open tasks and today's completions
      if (viewingToday && !t.fields.done && due && due < key) return true
      if (viewingToday && t.fields.done && t.fields.completedAt && isToday(new Date(String(t.fields.completedAt)))) return true
      return false
    })
    .sort(
      (a, b) =>
        Number(!!a.fields.done) - Number(!!b.fields.done) ||
        String(a.fields.due ?? '').localeCompare(String(b.fields.due ?? '')),
    )

  return (
    <section className="card">
      <h3>
        Tasks <span className="muted small">{tasks.filter((t) => !t.fields.done).length} open</span>
      </h3>
      <form
        className="quick-add"
        onSubmit={(e) => {
          e.preventDefault()
          if (!title.trim()) return
          createEntity('task', title.trim(), { done: false, due: key, priority: 'Normal' })
          setTitle('')
        }}
      >
        <input placeholder="Add a task for this day…" value={title} onChange={(e) => setTitle(e.target.value)} />
      </form>
      {tasks.length ? tasks.map((t) => <TaskRow key={t.id} task={t} />) : <Empty>Nothing due. 🌤</Empty>}
    </section>
  )
}

function ComingUp({ day }: { day: Date }) {
  const entities = useStore((s) => s.entities)
  const items: { e: Entity; label: string; days: number }[] = []
  for (const e of entities) {
    if (e.typeId === 'person' && e.fields.birthday) {
      const b = parseISO(String(e.fields.birthday))
      let next = setYear(b, day.getFullYear())
      if (differenceInCalendarDays(next, day) < 0) next = setYear(b, day.getFullYear() + 1)
      const days = differenceInCalendarDays(next, day)
      if (days <= 30) items.push({ e, label: '🎂 Birthday', days })
    }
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
            <Link to={`/entities/${e.id}`}>{e.title}</Link>
            <span className="muted small">
              {' '}
              {label} {days === 0 ? 'today' : `in ${days}d`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function GoalsGlance() {
  const entities = useStore((s) => s.entities)
  const order = useStore((s) => s.dashboardOrder)
  const goals = entities
    .filter((e) => e.typeId === 'goal' && e.fields.showOnDashboard)
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
  if (!goals.length) return null
  return (
    <section className="card">
      <h3>
        Goals <Link to="/goals" className="small">Dashboard →</Link>
      </h3>
      {goals.map((g) => (
        <GoalMini key={g.id} goal={g} />
      ))}
    </section>
  )
}

function GoalMini({ goal }: { goal: Entity }) {
  const s = useGoalStats(goal)
  return (
    <Link to={`/entities/${goal.id}`} className="goal-mini">
      <div className="row between">
        <span>{goal.title}</span>
        <span className="muted small">
          {Number.isInteger(s.current) ? s.current : s.current.toFixed(1)}/{s.cfg.target}
        </span>
      </div>
      <div className="meter">
        <div style={{ width: `${s.pct * 100}%` }} />
      </div>
    </Link>
  )
}

