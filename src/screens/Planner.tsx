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
  isLeapYear,
} from 'date-fns'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent,
  type CSSProperties,
} from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  PlanItemEditor,
  draftTarget,
  eventTarget,
  taskTarget,
  taskTimes,
  type EditTarget,
  type ItemKind,
} from '../components/EventEditor'
import { useGoalStats } from '../components/GoalWidget'
import { TaskRow } from '../components/TaskRow'
import { SpaceBadge } from '../components/Spaces'
import { Empty } from '../components/ui'
import { overallStatus, syncAll, useSyncStatus } from '../lib/sync'
import { WEEK_OPTS } from '../lib/goals'
import { linkedIds, lookOf, typeOf, useStore } from '../store'
import { eventStatus, kindOf, OUTCOME_LABEL, OUTCOME_MARK } from '../lib/outcomes'
import { routineState } from '../lib/routines'
import type { CalEvent, Entity } from '../types'

const HOUR_PX = 52
const SNAP_MIN = 15
const MIN_DUR = 15
const LONG_PRESS_MS = 350

/** Anything that sits on the timeline. */
interface Item {
  key: string
  kind: ItemKind
  id: string
  title: string
  start: number
  end: number
  event?: CalEvent
  task?: Entity
}

interface Placed {
  item: Item
  top: number
  height: number
  col: number
  cols: number
}

/** Lay out overlapping items side by side. */
function layout(items: Item[], day: Date): Placed[] {
  const dayStart = startOfDay(day).getTime()
  const dayEnd = endOfDay(day).getTime()
  const rows = items
    .map((item) => {
      const s = Math.max(item.start, dayStart)
      const e = Math.min(item.end, dayEnd)
      return { item, s, e: Math.max(e, s + 15 * 60000) }
    })
    .sort((a, b) => a.s - b.s || b.e - a.e)

  const out: Placed[] = []
  let cluster: { row: (typeof rows)[0]; col: number }[] = []
  let clusterEnd = -1
  const flush = () => {
    const cols = Math.max(1, ...cluster.map((c) => c.col + 1))
    for (const c of cluster)
      out.push({
        item: c.row.item,
        top: ((c.row.s - dayStart) / 3600000) * HOUR_PX,
        height: Math.max(((c.row.e - c.row.s) / 3600000) * HOUR_PX - 2, 20),
        col: c.col,
        cols,
      })
    cluster = []
  }
  for (const r of rows) {
    if (r.s >= clusterEnd && cluster.length) flush()
    const used = new Set(cluster.filter((c) => c.row.e > r.s).map((c) => c.col))
    let col = 0
    while (used.has(col)) col++
    cluster.push({ row: r, col })
    clusterEnd = Math.max(clusterEnd, r.e)
  }
  if (cluster.length) flush()
  return out
}

interface Drag {
  item: Item
  mode: 'move' | 'resize'
  pointerId: number
  pointerType: string
  x0: number
  y0: number
  scroll0: number
  active: boolean
  timer?: number
  start: number
  end: number
}

export function Planner() {
  const [params, setParams] = useSearchParams()
  const day = params.get('d') ? parseISO(params.get('d')!) : startOfDay(new Date())
  const dayKey = format(day, 'yyyy-MM-dd')
  const setDay = (d: Date) => setParams({ d: format(d, 'yyyy-MM-dd') }, { replace: true })

  const events = useStore((s) => s.events)
  const eventKinds = useStore((s) => s.eventKinds)
  const entities = useStore((s) => s.entities)
  const types = useStore((s) => s.types)
  const links = useStore((s) => s.links)
  const dayNotes = useStore((s) => s.dayNotes)
  const setDayNote = useStore((s) => s.setDayNote)
  const upsertEvent = useStore((s) => s.upsertEvent)
  const updateEntity = useStore((s) => s.updateEntity)
  const toggleTask = useStore((s) => s.toggleTask)
  const [editing, setEditing] = useState<EditTarget | null>(null)

  // deep link: /?d=…&event=<id> opens that event
  const linkedEvent = params.get('event')
  useEffect(() => {
    if (!linkedEvent) return
    const ev = useStore.getState().events.find((e) => e.id === linkedEvent)
    if (ev) setEditing(eventTarget(ev))
    const next = new URLSearchParams(params)
    next.delete('event')
    setParams(next, { replace: true })
  }, [linkedEvent]) // eslint-disable-line react-hooks/exhaustive-deps
  const scrollRef = useRef<HTMLDivElement>(null)

  const dayStart = startOfDay(day).getTime()
  const dayEnd = endOfDay(day).getTime()

  const items = useMemo(() => {
    const out: Item[] = []
    for (const ev of events) {
      const s = new Date(ev.start).getTime()
      const e = new Date(ev.end).getTime()
      if (s <= dayEnd && e >= dayStart)
        out.push({ key: 'e:' + ev.id, kind: 'event', id: ev.id, title: ev.title, start: s, end: e, event: ev })
    }
    for (const t of entities) {
      if (t.typeId !== 'task') continue
      const times = taskTimes(t)
      if (!times) continue
      const s = times.start.getTime()
      const e = times.end.getTime()
      if (s <= dayEnd && e >= dayStart)
        out.push({ key: 't:' + t.id, kind: 'task', id: t.id, title: t.title, start: s, end: e, task: t })
    }
    return out
  }, [events, entities, dayStart, dayEnd])

  /* ---------- drag & resize ---------- */
  const dragRef = useRef<Drag | null>(null)
  const [preview, setPreview] = useState<{ key: string; start: number; end: number; mode: Drag['mode'] } | null>(null)
  const suppressClickUntil = useRef(0)
  // Window listeners need stable identities; they delegate to the latest handlers.
  const handlers = useRef({ move: (_e: PointerEvent) => {}, up: () => {}, cancel: () => {} })
  const listeners = useRef({
    move: (e: PointerEvent) => handlers.current.move(e),
    up: () => handlers.current.up(),
    cancel: () => handlers.current.cancel(),
  }).current

  const allDay = items.filter((i) => i.event?.allDay)
  // birthdays show up automatically, unless there's already an all-day birthday event for that person
  const birthdays = useMemo(() => {
    const md = format(day, 'MM-dd')
    const leapless = md === '02-28' && !isLeapYear(day) // Feb 29 birthdays show on the 28th
    return entities
      .filter((e) => {
        const b = typeof e.fields.birthday === 'string' ? e.fields.birthday : ''
        if (e.typeId !== 'person' || b.length < 10) return false
        const bmd = b.slice(5, 10)
        if (bmd !== md && !(leapless && bmd === '02-29')) return false
        return !allDay.some((i) => i.event?.entityIds.includes(e.id) && /birthday/i.test(i.title))
      })
      .map((e) => {
        const year = Number(e.fields.birthday!.toString().slice(0, 4))
        const age = year > 1604 && year < day.getFullYear() ? day.getFullYear() - year : null
        return { e, age }
      })
  }, [entities, day, allDay])
  const timed = useMemo(
    () =>
      layout(
        items
          .filter((i) => !i.event?.allDay)
          .map((i) => (preview && preview.key === i.key ? { ...i, start: preview.start, end: preview.end } : i)),
        day,
      ),
    [items, preview, dayKey], // eslint-disable-line react-hooks/exhaustive-deps
  )

  const computeTimes = (d: Drag, clientY: number) => {
    const scroll = scrollRef.current?.scrollTop ?? 0
    const dy = clientY - d.y0 + (scroll - d.scroll0)
    const deltaMin = Math.round(((dy / HOUR_PX) * 60) / SNAP_MIN) * SNAP_MIN
    const delta = deltaMin * 60000
    if (d.mode === 'move') {
      const dur = d.item.end - d.item.start
      let start = d.item.start + delta
      start = Math.max(dayStart, Math.min(start, dayEnd + 1 - dur))
      return { start, end: start + dur }
    }
    const end = Math.max(d.item.start + MIN_DUR * 60000, Math.min(d.item.end + delta, dayEnd + 1))
    return { start: d.item.start, end }
  }

  const activate = (d: Drag) => {
    d.active = true
    setPreview({ key: d.item.key, start: d.item.start, end: d.item.end, mode: d.mode })
    if (d.pointerType !== 'mouse') navigator.vibrate?.(12)
  }

  const endDrag = (commit: boolean) => {
    const d = dragRef.current
    if (!d) return
    clearTimeout(d.timer)
    window.removeEventListener('pointermove', listeners.move)
    window.removeEventListener('pointerup', listeners.up)
    window.removeEventListener('pointercancel', listeners.cancel)
    dragRef.current = null
    if (d.active) {
      suppressClickUntil.current = Date.now() + 400
      if (commit && (d.start !== d.item.start || d.end !== d.item.end)) {
        if (d.item.event) {
          upsertEvent({ ...d.item.event, start: new Date(d.start).toISOString(), end: new Date(d.end).toISOString() })
        } else if (d.item.task) {
          updateEntity(d.item.id, {
            fields: {
              ...d.item.task.fields,
              start: new Date(d.start).toISOString(),
              duration: Math.round((d.end - d.start) / 60000),
            },
          })
        }
      }
    }
    setPreview(null)
  }

  handlers.current.move = (e: PointerEvent) => {
    const d = dragRef.current
    if (!d || e.pointerId !== d.pointerId) return
    if (!d.active) {
      const dist = Math.hypot(e.clientX - d.x0, e.clientY - d.y0)
      if (d.pointerType === 'mouse') {
        if (dist > 4) activate(d)
        else return
      } else {
        // finger moved before the long-press fired: it's a scroll, not a drag
        if (dist > 8) endDrag(false)
        return
      }
    }
    // auto-scroll near the edges of the timeline
    const sc = scrollRef.current
    if (sc) {
      const r = sc.getBoundingClientRect()
      if (e.clientY < r.top + 40) sc.scrollTop -= 12
      else if (e.clientY > r.bottom - 40) sc.scrollTop += 12
    }
    const t = computeTimes(d, e.clientY)
    if (t.start !== d.start || t.end !== d.end) {
      d.start = t.start
      d.end = t.end
      setPreview({ key: d.item.key, start: t.start, end: t.end, mode: d.mode })
    }
  }
  handlers.current.up = () => endDrag(true)
  handlers.current.cancel = () => endDrag(false)

  const beginPointer = (e: ReactPointerEvent, item: Item, mode: Drag['mode']) => {
    if (e.button !== 0 || dragRef.current) return
    if ((e.target as HTMLElement).closest('.ev-check')) return
    const d: Drag = {
      item,
      mode,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      x0: e.clientX,
      y0: e.clientY,
      scroll0: scrollRef.current?.scrollTop ?? 0,
      active: false,
      start: item.start,
      end: item.end,
    }
    dragRef.current = d
    window.addEventListener('pointermove', listeners.move)
    window.addEventListener('pointerup', listeners.up)
    window.addEventListener('pointercancel', listeners.cancel)
    if (mode === 'resize') {
      e.stopPropagation()
      e.preventDefault()
      activate(d)
    } else if (e.pointerType !== 'mouse') {
      d.timer = window.setTimeout(() => dragRef.current === d && activate(d), LONG_PRESS_MS)
    }
  }

  // While dragging on touch, stop the browser from scrolling the page/timeline.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const block = (e: globalThis.TouchEvent) => {
      if (dragRef.current?.active) e.preventDefault()
    }
    el.addEventListener('touchmove', block, { passive: false })
    return () => el.removeEventListener('touchmove', block)
  }, [])
  useEffect(() => () => endDrag(false), []) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- misc ---------- */
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: HOUR_PX * 6.5 })
  }, [])

  const weekStart = startOfWeek(day, WEEK_OPTS)
  const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const countOn = (d: Date) =>
    events.filter((e) => isSameDay(new Date(e.start), d)).length +
    entities.filter((t) => t.typeId === 'task' && t.fields.start && isSameDay(new Date(String(t.fields.start)), d)).length

  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000)
    return () => clearInterval(t)
  }, [])

  const onGridClick = (e: MouseEvent<HTMLDivElement>) => {
    if (Date.now() < suppressClickUntil.current) return
    if ((e.target as HTMLElement).closest('.event')) return
    const rect = e.currentTarget.getBoundingClientRect()
    const y = e.clientY - rect.top
    const halfHours = Math.floor(y / (HOUR_PX / 2))
    const start = new Date(dayStart + halfHours * 30 * 60000)
    setEditing(draftTarget(start))
  }

  const openItem = (item: Item) => {
    if (Date.now() < suppressClickUntil.current) return
    setEditing(item.event ? eventTarget(item.event) : taskTarget(item.task!))
  }

  const nextSlot = () => {
    const start = new Date(day)
    if (isToday(day)) {
      const n = new Date()
      start.setHours(n.getHours(), n.getMinutes() < 30 ? 30 : 60, 0, 0)
    } else start.setHours(9, 0, 0, 0)
    return start
  }

  const scheduleTask = (t: Entity) => {
    const start = nextSlot()
    updateEntity(t.id, { fields: { ...t.fields, start: start.toISOString(), duration: 30, due: dayKey } })
    setTab('schedule')
    requestAnimationFrame(() =>
      scrollRef.current?.scrollTo({ top: ((start.getTime() - dayStart) / 3600000 - 1) * HOUR_PX, behavior: 'smooth' }),
    )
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
    if (Date.now() < suppressClickUntil.current) return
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
          <div className="day-nav" role="group" aria-label="Change day">
            <button className="btn" onClick={() => setDay(addDays(day, -1))} aria-label="Previous day">
              ‹
            </button>
            <button className="btn" onClick={() => setDay(startOfDay(new Date()))} disabled={isToday(day)}>
              Today
            </button>
            <button className="btn" onClick={() => setDay(addDays(day, 1))} aria-label="Next day">
              ›
            </button>
          </div>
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
          <SyncButton />
          <button className="btn wide-only" aria-label="New task" onClick={() => setEditing(draftTarget(nextSlot(), 30, [], 'task'))}>
            ＋ Task
          </button>
          <button className="btn primary" aria-label="New event or task" onClick={() => setEditing(draftTarget(nextSlot()))}>
            ＋ <span className="wide-only">Event</span>
            <span className="narrow-only">New</span>
          </button>
        </div>
      </header>

      {entities.length === 0 && events.length === 0 && <Welcome />}
      <RoutinesDue />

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
          {items.length > 0 && <span className="badge">{items.length}</span>}
        </button>
        <button role="tab" aria-selected={tab === 'day'} className={tab === 'day' ? 'sel' : ''} onClick={() => setTab('day')}>
          Tasks &amp; plan
          {openTasks > 0 && <span className="badge">{openTasks}</span>}
        </button>
      </div>

      <div className="planner-body" data-tab={tab} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <section className="timeline-card card">
          {allDay.length + birthdays.length > 0 && (
            <div className="all-day">
              {birthdays.map(({ e, age }) => (
                <Link key={'bd:' + e.id} className="all-day-ev birthday" to={`/entities/${e.id}`} style={{ '--c': lookOf(types, e).color } as CSSProperties}>
                  🎂 {e.title}
                  {age ? <span className="muted"> · turns {age}</span> : null}
                </Link>
              ))}
              {allDay.map((it) => (
                <button key={it.key} className="all-day-ev" onClick={() => openItem(it)}>
                  {it.title}
                </button>
              ))}
            </div>
          )}
          <div className={'timeline-scroll' + (preview ? ' dragging' : '')} ref={scrollRef}>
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
                {timed.map(({ item, top, height, col, cols }) => {
                  const isTask = item.kind === 'task'
                  const linkIds = item.event ? item.event.entityIds : linkedIds(links, item.id)
                  const linked = linkIds
                    .map(entityById)
                    .filter((x): x is Entity => !!x && x.typeId !== 'task')
                  // An item takes the look of what it's about: a task's own icon/color if set,
                  // otherwise the first linked person/project/goal, otherwise the default.
                  const lead = linked[0] ? lookOf(types, linked[0]) : null
                  const own = item.task && (item.task.icon || item.task.color) ? lookOf(types, item.task) : null
                  // events of a kind take the kind's look (the people are shown as chips)
                  const kd = kindOf(eventKinds, item.event?.kind)
                  const color = item.task?.color || kd?.color || lead?.color || (isTask ? typeOf(types, 'task').color : 'var(--accent)')
                  const icon = item.task?.icon || kd?.icon || lead?.icon || own?.icon
                  const status = item.event ? eventStatus(item.event, eventKinds, now.getTime()) : null
                  const mark = status ? OUTCOME_MARK[status] : undefined
                  const dragging = preview?.key === item.key
                  const done = isTask && !!item.task?.fields.done
                  const ev = item.event
                  return (
                    <div
                      key={item.key}
                      role="button"
                      tabIndex={0}
                      aria-label={`${isTask ? 'Task' : 'Event'}: ${item.title}, ${format(item.start, 'h:mm a')}`}
                      className={
                        'event' +
                        (isTask ? ' task' : '') +
                        (done ? ' done' : '') +
                        (height < 40 ? ' short' : '') +
                        (status ? ' st-' + status : '') +
                        (dragging ? ' dragging ' + preview!.mode : '')
                      }
                      style={{
                        top,
                        height,
                        left: dragging ? '2px' : `calc(${(col / cols) * 100}% + 2px)`,
                        width: dragging ? 'calc(100% - 4px)' : `calc(${100 / cols}% - 4px)`,
                        ['--c' as string]: color,
                      }}
                      onPointerDown={(e) => beginPointer(e, item, 'move')}
                      onContextMenu={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation()
                        openItem(item)
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && openItem(item)}
                    >
                      {isTask && (
                        <input
                          type="checkbox"
                          className="ev-check"
                          checked={done}
                          aria-label={`Mark ${item.title} ${done ? 'not done' : 'done'}`}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleTask(item.id)}
                        />
                      )}
                      <span className="ev-body">
                        <span className="ev-title">
                          {icon && <span className="ev-icon">{icon}</span>}
                          {item.title}
                          {mark && (ev?.outcome || status === 'awaiting') && (
                            <span className="ev-mark" title={OUTCOME_LABEL[status!]}>
                              {mark}
                            </span>
                          )}
                        </span>
                        <span className="ev-time">
                          <SpaceBadge record={item.event ?? item.task ?? {}} hideDefault />
                          {format(item.start, 'h:mm')}–{format(item.end, 'h:mm a')}
                          {ev?.location && ` · ${ev.location}`}
                        </span>
                        {linked.length > 0 && height >= 56 && (
                          <span className="ev-links">
                            {linked.map((l) => (
                              <span key={l.id} className="ev-link" style={{ ['--lc' as string]: lookOf(types, l).color }}>
                                {lookOf(types, l).icon} {l.title}
                              </span>
                            ))}
                          </span>
                        )}
                      </span>
                      <span
                        className="ev-resize"
                        aria-hidden
                        onPointerDown={(e) => beginPointer(e, item, 'resize')}
                        onClick={(e) => e.stopPropagation()}
                      />
                    </div>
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
              value={dayNotes[dayKey]?.text ?? ''}
              onChange={(e) => setDayNote(dayKey, e.target.value)}
            />
          </section>
          <DidItHappen now={now} onOpen={(ev) => setEditing(eventTarget(ev))} />
          <DayTasks day={day} onSchedule={scheduleTask} onOpen={(t) => setEditing(taskTarget(t, day))} />
          <ComingUp day={day} />
          <GoalsGlance />
        </aside>
      </div>

      {editing && <PlanItemEditor target={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

/** Past events whose kind needs an answer: one tap each. */
function DidItHappen({ now, onOpen }: { now: Date; onOpen: (ev: CalEvent) => void }) {
  const events = useStore((s) => s.events)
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

function DayTasks({
  day,
  onSchedule,
  onOpen,
}: {
  day: Date
  onSchedule: (t: Entity) => void
  onOpen: (t: Entity) => void
}) {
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
        String(a.fields.start ?? '~').localeCompare(String(b.fields.start ?? '~')) ||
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
      {tasks.length ? (
        tasks.map((t) => <TaskRow key={t.id} task={t} onSchedule={onSchedule} onOpen={onOpen} />)
      ) : (
        <Empty>Nothing due. 🌤</Empty>
      )}
    </section>
  )
}

function ComingUp({ day }: { day: Date }) {
  const entities = useStore((s) => s.entities)
  const types = useStore((s) => s.types)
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
            <Link to={`/entities/${e.id}`}>
              {lookOf(types, e).icon} {e.title}
            </Link>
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
  const types = useStore((st) => st.types)
  const look = lookOf(types, goal)
  return (
    <Link to={`/entities/${goal.id}`} className="goal-mini" style={{ ['--gc' as string]: look.color }}>
      <div className="row between">
        <span>
          {look.icon} {goal.title}
        </span>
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


/** Sync status across Google spaces; tap to sync (and to renew a Google sign-in when one has expired). */
function SyncButton() {
  const spaces = useStore((s) => s.spaces)
  const status = useSyncStatus((s) => s.spaces)
  const [err, setErr] = useState('')
  const { worst, pending, any } = overallStatus(spaces, status)
  if (!any || !worst) return null
  const st = worst.st.state
  const who = spaces.filter((x) => x.kind === 'google').length > 1 ? ` ${worst.space.icon}` : ''
  const label =
    st === 'syncing'
      ? 'Syncing…'
      : st === 'needs-auth'
        ? `Sign in to sync${who}`
        : st === 'error'
          ? 'Sync failed'
          : st === 'offline'
            ? 'Offline'
            : pending
              ? `${pending} to sync`
              : 'Synced'
  const needsYou = st === 'needs-auth' || st === 'error'
  return (
    <button
      className={'btn sync-btn ' + st + (needsYou ? ' attention' : '')}
      title={err || worst.st.message || `Sync: ${label}`}
      aria-label={`Sync: ${label}`}
      disabled={st === 'syncing'}
      onClick={() => {
        setErr('')
        syncAll(true).catch((e: Error) => setErr(e.message))
      }}
    >
      <span aria-hidden className={st === 'syncing' ? 'spin' : ''}>
        {st === 'error' ? '⚠️' : st === 'syncing' ? '⟳' : '☁️'}
      </span>
      <span className="sync-label">{label}</span>
      {pending > 0 && st !== 'syncing' && <span className="sync-badge">{pending}</span>}
    </button>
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
        Tap the timeline to add an event or task, or add people and projects in the Library.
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
