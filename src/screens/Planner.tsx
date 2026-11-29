import { allOccurrences, taskPreviews } from '../lib/repeat'
import { ScopeChoice, type Scope } from '../components/Repeat'
import {
  addDays,
  differenceInCalendarDays,
  endOfDay,
  format,
  isToday,
  parseISO,
  setHours,
  startOfDay,
} from 'date-fns'
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent,
  type CSSProperties,
} from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { CalendarIcon } from '../components/Icons'
import { PeopleStack } from '../components/PeopleStack'
import { isCheckin } from '../lib/checkins'
import { stackSize } from '../lib/people'
import { MonthGrid, StripToggle, WeekStrip, type StripMode } from '../components/DayStrip'
import {
  PlanItemEditor,
  draftTarget,
  eventTarget,
  taskTarget,
  taskTimes,
  type EditTarget,
  type ItemKind,
} from '../components/EventEditor'
import { SpaceBadge, DeviceOnlyPrompt } from '../components/Spaces'
import { NoteComposer, NoteList, NoteModal } from '../components/Notes'
import { isNote, noteAt, noteLine } from '../lib/notes'
import { DEFAULT_PLANNER_HOURS, linkedIds, lookOf, spaceOf, typeOf, useOccurrences, useStore } from '../store'
import { eventStatus, kindOf, OUTCOME_LABEL, OUTCOME_MARK } from '../lib/outcomes'
import { occurrences, routineState } from '../lib/routines'
import { upcomingOccasions, yearsLabel } from '../lib/occasions'
import type { CalEvent, Entity, Routine } from '../types'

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
  /** a later repeat of a repeating task, shown ahead of time (opens the task; can't be dragged) */
  preview?: boolean
  /** a planning routine's occurrence (opens its session) */
  routine?: Routine
  period?: string
}

interface Placed {
  item: Item
  top: number
  height: number
  col: number
  cols: number
}

/** Lay out overlapping items side by side. */
function layout(items: Item[], dayStart: number, dayEnd: number): Placed[] {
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

  const events = useOccurrences()
  const routines = useStore((s) => s.routines)
  const navigate = useNavigate()
  const eventKinds = useStore((s) => s.eventKinds)
  const entities = useStore((s) => s.entities)
  const types = useStore((s) => s.types)
  const links = useStore((s) => s.links)
  const upsertEvent = useStore((s) => s.upsertEvent)
  const updateEntity = useStore((s) => s.updateEntity)
  const toggleTask = useStore((s) => s.toggleTask)
  const [editing, setEditing] = useState<EditTarget | null>(null)
  const [openNote, setOpenNote] = useState<string | null>(null)

  // deep link: /?d=…&event=<id> opens that event
  const linkedEvent = params.get('event')
  useEffect(() => {
    if (!linkedEvent) return
    const ev = allOccurrences(useStore.getState().events).find((e) => e.id === linkedEvent)
    if (ev) setEditing(eventTarget(ev))
    const next = new URLSearchParams(params)
    next.delete('event')
    setParams(next, { replace: true })
  }, [linkedEvent]) // eslint-disable-line react-hooks/exhaustive-deps
  const scrollRef = useRef<HTMLDivElement>(null)

  const midnight = startOfDay(day).getTime()
  const dayEndFull = endOfDay(day).getTime()
  const dayNoteList = notesOnDay(entities, day)

  const items = useMemo(() => {
    const out: Item[] = []
    for (const ev of events) {
      // check-ins stay off the schedule (they're tallied on the Plan tab)
      if (isCheckin(ev, eventKinds)) continue
      const s = new Date(ev.start).getTime()
      const e = new Date(ev.end).getTime()
      if (s <= dayEndFull && e >= midnight)
        out.push({ key: 'e:' + ev.id, kind: 'event', id: ev.id, title: ev.title, start: s, end: e, event: ev })
    }
    for (const t of entities) {
      if (t.typeId !== 'task') continue
      const times = taskTimes(t)
      if (!times) continue
      const s = times.start.getTime()
      const e = times.end.getTime()
      if (s <= dayEndFull && e >= midnight)
        out.push({ key: 't:' + t.id, kind: 'task', id: t.id, title: t.title, start: s, end: e, task: t })
    }
    // planning routines, at their time
    for (const r of routines)
      for (const d of occurrences(r, new Date(midnight), new Date(dayEndFull))) {
        const s = d.getTime()
        out.push({ key: 'r:' + r.id + s, kind: 'event', id: r.id, title: r.name || 'Planning', start: s, end: s + (r.minutes ?? 30) * 60000, routine: r, period: format(d, 'yyyy-MM-dd') })
      }
    // later repeats of repeating tasks that have a time of day
    for (const t of entities) {
      if (t.typeId !== 'task' || !t.repeat || (!t.repeat.time && !t.fields.start)) continue
      const dur = (t.repeat.duration ?? (Number(t.fields.duration) || 30)) * 60000
      for (const d of taskPreviews(t, new Date(midnight), new Date(dayEndFull)))
        out.push({ key: 'p:' + t.id + d.getTime(), kind: 'task', id: t.id, title: t.title, start: d.getTime(), end: d.getTime() + dur, task: t, preview: true })
    }
    return out
  }, [events, entities, routines, midnight, dayEndFull, eventKinds])

  // The hours shown: your planner day (Settings), stretched to fit anything scheduled outside it.
  // Based on the saved items (not a drag in progress), so the timeline doesn't jump mid-drag.
  const hoursPref = useStore((s) => s.plannerHours)
  const { firstH, lastH } = useMemo(() => {
    let firstH = hoursPref?.start ?? DEFAULT_PLANNER_HOURS.start
    let lastH = hoursPref?.end ?? DEFAULT_PLANNER_HOURS.end
    for (const i of items) {
      if (i.event?.allDay) continue
      const s = Math.max(i.start, midnight)
      const e = Math.min(i.end, dayEndFull + 1)
      firstH = Math.min(firstH, Math.floor((s - midnight) / 3600000))
      lastH = Math.max(lastH, Math.ceil((e - midnight) / 3600000))
    }
    return { firstH: Math.max(0, firstH), lastH: Math.min(24, Math.max(lastH, firstH + 1)) }
  }, [items, hoursPref, midnight, dayEndFull])
  const dayStart = midnight + firstH * 3600000
  const dayEnd = midnight + lastH * 3600000 - 1

  /* ---------- drag & resize ---------- */
  const dragRef = useRef<Drag | null>(null)
  const [preview, setPreview] = useState<{ key: string; start: number; end: number; mode: Drag['mode'] } | null>(null)
  const suppressClickUntil = useRef(0)
  // Touch: the resize handle appears only on the event you've long-pressed ("armed"), so it can't
  // swallow taps on short events or turn a scroll into a resize. A mouse gets it on hover.
  const [armed, setArmed] = useState<string | null>(null)
  const finePointer = useMemo(() => matchMedia('(hover: hover) and (pointer: fine)').matches, [])
  useEffect(() => {
    if (!armed) return
    // a touch anywhere but the armed event puts its handle away
    const away = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest?.(`[data-key="${CSS.escape(armed)}"]`)) setArmed(null)
    }
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  }, [armed])
  // Window listeners need stable identities; they delegate to the latest handlers.
  const handlers = useRef({ move: (_e: PointerEvent) => {}, up: () => {}, cancel: () => {} })
  const listeners = useRef({
    move: (e: PointerEvent) => handlers.current.move(e),
    up: () => handlers.current.up(),
    cancel: () => handlers.current.cancel(),
  }).current

  const allDay = items.filter((i) => i.event?.allDay)
  // birthdays show up automatically, unless there's already an all-day birthday event for that person
  // birthdays and important dates show up on their day, unless there's already an all-day event for it
  const birthdays = useMemo(
    () =>
      upcomingOccasions(entities, types, day, 0).filter(
        (o) => !allDay.some((i) => i.event?.entityIds.includes(o.entity.id) && i.title.toLowerCase().includes(o.text.toLowerCase())),
      ),
    [entities, types, day, allDay],
  )
  const timed = useMemo(
    () =>
      layout(
        items
          .filter((i) => !i.event?.allDay)
          .map((i) => (preview && preview.key === i.key ? { ...i, start: preview.start, end: preview.end } : i)),
        dayStart,
        dayEnd,
      ),
    [items, preview, dayStart, dayEnd],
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
      // after a long-press (moved or not), leave the handle out so it can be resized next
      if (d.pointerType !== 'mouse') setArmed(d.item.key)
      if (commit && (d.start !== d.item.start || d.end !== d.item.end)) {
        // a repeating event or task: ask before saving (the item stays where it was dropped meanwhile)
        if (d.item.event?.seriesId || d.item.task?.repeat) {
          setScopeAsk({ ...d })
          return
        }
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

  const [scopeAsk, setScopeAsk] = useState<Drag | null>(null)
  const changeOccurrence = useStore((s) => s.changeOccurrence)
  const applyScoped = (d: Drag, scope: Scope) => {
    if (d.item.event) {
      changeOccurrence(d.item.event, { ...d.item.event, start: new Date(d.start).toISOString(), end: new Date(d.end).toISOString() }, scope === 'all' ? 'future' : scope)
    } else if (d.item.task?.repeat) {
      const t = d.item.task
      const rule = t.repeat!
      const minutes = Math.round((d.end - d.start) / 60000)
      // the series keeps its own time of day unless the change is for the following ones too
      const keep = rule.time ? rule : { ...rule, time: format(d.item.start, 'HH:mm'), duration: Math.round((d.item.end - d.item.start) / 60000) }
      updateEntity(t.id, {
        fields: { ...t.fields, start: new Date(d.start).toISOString(), duration: minutes },
        repeat: scope === 'this' ? keep : { ...rule, time: format(d.start, 'HH:mm'), duration: minutes },
      })
    }
    setScopeAsk(null)
    setPreview(null)
  }

  const beginPointer = (e: ReactPointerEvent, item: Item, mode: Drag['mode']) => {
    if (e.button !== 0 || dragRef.current || item.preview || item.routine) return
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
      // a mouse starts resizing once it moves (a plain click opens the event); a finger on a
      // visible handle has already been through a long-press, so it starts right away
      if (e.pointerType !== 'mouse') activate(d)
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
  // open the timeline at a useful spot: an hour before now (today), else just before the first item
  useEffect(() => {
    const firstItem = items.filter((i) => !i.event?.allDay).sort((a, b) => a.start - b.start)[0]
    const at = isToday(day) ? Date.now() - 3600000 : firstItem ? firstItem.start - 1800000 : dayStart
    scrollRef.current?.scrollTo({ top: Math.max(0, ((at - dayStart) / 3600000) * HOUR_PX) })
  }, [dayKey]) // eslint-disable-line react-hooks/exhaustive-deps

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
    setSlotMenu({ start, x: e.clientX, y: e.clientY, top: halfHours * (HOUR_PX / 2) })
  }
  const [slotMenu, setSlotMenu] = useState<{ start: Date; x: number; y: number; top: number } | null>(null)

  const openItem = (item: Item) => {
    if (Date.now() < suppressClickUntil.current) return
    if (item.routine) return navigate(`/routines/${item.routine.id}?period=${item.period}`)
    setEditing(item.event ? eventTarget(item.event) : taskTarget(item.task!))
  }

  const entityById = (id: string) => entities.find((x) => x.id === id)
  const allDayPeople = (it: Item) => (it.event?.entityIds ?? []).map(entityById).filter((x): x is Entity => x?.typeId === 'person')

  const [tab, setTab] = useState<'schedule' | 'day'>('schedule')
  // week row or month grid (remembered on this device)
  const [strip, setStripState] = useState<StripMode>(() => {
    try {
      return localStorage.getItem('casebook-strip') === 'month' ? 'month' : 'week'
    } catch {
      return 'week'
    }
  })
  const setStrip = (m: StripMode) => {
    setStripState(m)
    try {
      localStorage.setItem('casebook-strip', m)
    } catch {
      /* private mode: just this session */
    }
  }
  // tasks without a time live in the all-day row: due this day (and, today, any still open from before)
  const dayTasks = tasksForDay(entities, day)
  const dayPreviews = entities.filter(
    (t) => t.typeId === 'task' && t.repeat && !t.repeat.time && !t.fields.start && !t.fields.done && taskPreviews(t, startOfDay(day), endOfDay(day)).length > 0,
  )
  const taskColor = (t: Entity) => {
    const lead = linkedIds(links, t.id).map(entityById).find((x) => x && x.typeId !== 'task' && !isNote(x))
    return t.color || (lead ? lookOf(types, lead).color : typeOf(types, 'task').color)
  }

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
      <div className="planner-bar">
        <label className={'date-jump btn' + (isToday(day) ? ' is-today' : '')} title="Pick a day">
          <CalendarIcon />
          <span>{isToday(day) ? 'Today' : format(day, day.getFullYear() === new Date().getFullYear() ? 'EEE, MMM d' : 'EEE, MMM d, yyyy')}</span>
          <input type="date" aria-label="Pick a day" value={dayKey} onChange={(e) => e.target.value && setDay(parseISO(e.target.value))} />
        </label>
        <StripToggle mode={strip} onChange={setStrip} />
        <div className="seg planner-seg" role="tablist">
          <button role="tab" aria-selected={tab === 'schedule'} className={tab === 'schedule' ? 'sel' : ''} onClick={() => setTab('schedule')}>
            <span className="tab-label">Schedule</span>
          </button>
          <button role="tab" aria-selected={tab === 'day'} className={tab === 'day' ? 'sel' : ''} onClick={() => setTab('day')}>
            <span className="tab-label">Plan</span>
          </button>
        </div>
      </div>

      {entities.length === 0 && events.length === 0 && <Welcome />}
      <DeviceOnlyPrompt />
      <RoutinesDue />

      {strip === 'month' ? <MonthGrid day={day} onPick={setDay} /> : <WeekStrip day={day} onPick={setDay} />}

      <div className="planner-body" data-tab={tab} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <section className="timeline-card card">
          <div className="all-day">
            {birthdays.map((o) => (
              <Link key={'oc:' + o.key} className="all-day-ev birthday" to={`/entities/${o.entity.id}`} style={{ '--c': lookOf(types, o.entity).color } as CSSProperties}>
                {o.icon} {o.birthday ? o.entity.title : `${o.text} · ${o.entity.title}`}
                {yearsLabel(o) ? <span className="muted"> · {yearsLabel(o)}</span> : null}
              </Link>
            ))}
            {allDay.map((it) => (
              <button key={it.key} className="all-day-ev" onClick={() => openItem(it)}>
                {it.title}
                {allDayPeople(it).length >= 2 && <PeopleStack people={allDayPeople(it)} />}
              </button>
            ))}
            {dayTasks.map((t) => {
              const overdue = !t.fields.done && String(t.fields.due) < dayKey
              return (
                <span
                  key={t.id}
                  className={'all-day-task' + (t.fields.done ? ' done' : '') + (overdue ? ' overdue' : '')}
                  style={{ '--c': taskColor(t) } as CSSProperties}
                >
                  <input
                    type="checkbox"
                    className="task-check"
                    checked={!!t.fields.done}
                    onChange={() => toggleTask(t.id)}
                    aria-label={`Mark ${t.title} ${t.fields.done ? 'not done' : 'done'}`}
                  />
                  <button onClick={() => setEditing(taskTarget(t, day))}>
                    {t.icon && <span aria-hidden>{t.icon} </span>}
                    {t.title}
                    {overdue && <span className="all-day-due"> · {format(parseISO(String(t.fields.due)), 'MMM d')}</span>}
                  </button>
                </span>
              )
            })}
            {dayPreviews.map((t) => (
              <button
                key={'p' + t.id}
                className="all-day-task preview"
                onClick={() => setEditing(taskTarget(t, day))}
                title="A later repeat: opens the current task; this one is created when it's ticked off"
              >
                <span aria-hidden>↻</span> {t.title}
              </button>
            ))}
            <button className="all-day-add" onClick={() => setEditing({ ...draftTarget(startOfDay(day), 30, [], 'task'), anyTime: true })}>
              ＋ Task
            </button>
          </div>
          <div className={'timeline-scroll' + (preview ? ' dragging' : '')} ref={scrollRef}>
            <div className="timeline" style={{ height: HOUR_PX * (lastH - firstH) }}>
              <div className="hours">
                {Array.from({ length: lastH - firstH }, (_, i) => (
                  <div key={i} className="hour-label" style={{ top: i * HOUR_PX }}>
                    {i === 0 ? '' : format(new Date(2000, 0, 1, firstH + i), 'h a')}
                  </div>
                ))}
              </div>
              <div className="grid" onClick={onGridClick}>
                {slotMenu && <div className="slot-ghost" style={{ top: slotMenu.top, height: HOUR_PX }} aria-hidden />}
                {Array.from({ length: lastH - firstH }, (_, i) => (
                  <div key={i} className="hour-line" style={{ top: i * HOUR_PX }} />
                ))}
                {isToday(day) && now.getTime() >= dayStart && now.getTime() <= dayEnd && (
                  <div className="now-line" style={{ top: ((now.getTime() - dayStart) / 3600000) * HOUR_PX }} />
                )}
                {dayNoteList.map((n) => {
                  const t = noteAt(n).getTime()
                  if (t < dayStart || t > dayEnd) return null
                  return (
                    <button
                      key={n.id}
                      className="note-mark"
                      style={{ top: ((t - dayStart) / 3600000) * HOUR_PX }}
                      title={`${format(t, 'h:mm a')} · ${noteLine(n)}`}
                      aria-label={`Note at ${format(t, 'h:mm a')}: ${noteLine(n)}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        setOpenNote(n.id)
                      }}
                    >
                      📝<span className="note-mark-text">{noteLine(n)}</span>
                    </button>
                  )
                })}
                {timed.map(({ item, top, height, col, cols }) => {
                  const isTask = item.kind === 'task'
                  const linkIds = item.event ? item.event.entityIds : linkedIds(links, item.id)
                  const linked = linkIds
                    .map(entityById)
                    .filter((x): x is Entity => !!x && x.typeId !== 'task' && !isNote(x))
                  // An item takes the look of what it's about: a task's own icon/color if set,
                  // otherwise the first linked person/project/goal, otherwise the default.
                  // with two or more people, each shows as a face on the block (and none leads its look)
                  const people = linked.filter((x) => x.typeId === 'person')
                  const group = people.length >= 2
                  const lead = linked[0] && !(group && linked[0].typeId === 'person') ? lookOf(types, linked[0]) : null
                  const own = item.task && (item.task.icon || item.task.color) ? lookOf(types, item.task) : null
                  // events of a kind take the kind's look (the people are shown as chips)
                  const kd = kindOf(eventKinds, item.event?.kind)
                  const color = item.routine?.color || item.task?.color || kd?.color || lead?.color || (isTask ? typeOf(types, 'task').color : 'var(--accent)')
                  const icon = item.routine?.icon || item.task?.icon || kd?.icon || lead?.icon || own?.icon
                  const status = item.event ? eventStatus(item.event, eventKinds, now.getTime()) : null
                  const mark = status ? OUTCOME_MARK[status] : undefined
                  const dragging = preview?.key === item.key
                  const done = isTask && !!item.task?.fields.done
                  const ev = item.event
                  return (
                    <div
                      key={item.key}
                      data-key={item.key}
                      role="button"
                      tabIndex={0}
                      aria-label={`${item.preview ? 'Upcoming repeat of task' : isTask ? 'Task' : 'Event'}: ${item.title}, ${format(item.start, 'h:mm a')}`}
                      className={
                        'event' +
                        (isTask ? ' task' : '') +
                        (group ? ' has-people' : '') +
                        (done ? ' done' : '') +
                        (height < 40 ? ' short' : '') +
                        (status ? ' st-' + status : '') +
                        (dragging ? ' dragging ' + preview!.mode : '') +
                        (armed === item.key ? ' armed' : '') +
                        (item.preview ? ' preview' : '')
                      }
                      style={{
                        top,
                        height,
                        left: dragging ? '2px' : `calc(${(col / cols) * 100}% + 2px)`,
                        width: dragging ? 'calc(100% - 4px)' : `calc(${100 / cols}% - 4px)`,
                        ['--c' as string]: color,
                        ...(group ? { ['--people-w' as string]: `${stackSize(people.length) * 20 + 6}px` } : {}),
                      }}
                      onPointerDown={(e) => beginPointer(e, item, 'move')}
                      onContextMenu={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation()
                        openItem(item)
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && openItem(item)}
                    >
                      {isTask && !item.preview && (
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
                          {(ev?.seriesId || item.task?.repeat) && (
                            <span className="ev-repeat" title="Repeats" aria-label="repeats">
                              ↻
                            </span>
                          )}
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
                        {linked.some((l) => !group || l.typeId !== 'person') && height >= 56 && (
                          <span className="ev-links">
                            {linked.filter((l) => !group || l.typeId !== 'person').map((l) => (
                              <span key={l.id} className="ev-link" style={{ ['--lc' as string]: lookOf(types, l).color }}>
                                {lookOf(types, l).icon} {l.title}
                              </span>
                            ))}
                          </span>
                        )}
                      </span>
                      {group && <PeopleStack people={people} className="ev-people" />}
                      {(finePointer || armed === item.key) && !item.preview && !item.routine && (
                        <span className="ev-resize" aria-hidden onPointerDown={(e) => beginPointer(e, item, 'resize')} />
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </section>

        <aside className="planner-side">
          <DayNotes day={day} />
          <DayCheckins day={day} />
          <DidItHappen now={now} onOpen={(ev) => setEditing(eventTarget(ev))} />
          <ComingUp day={day} />
        </aside>
      </div>

      {editing && <PlanItemEditor target={editing} onClose={() => setEditing(null)} />}
      {openNote && <NoteModal id={openNote} onClose={() => setOpenNote(null)} />}
      {scopeAsk && (
        <ScopeChoice
          title={scopeAsk.item.task ? 'Move repeating task' : 'Move repeating event'}
          noun={scopeAsk.item.task ? 'task' : 'event'}
          verb={scopeAsk.mode === 'resize' ? 'Resize' : 'Move'}
          onPick={(scope) => applyScoped(scopeAsk, scope)}
          onCancel={() => (setScopeAsk(null), setPreview(null))}
        />
      )}
      {slotMenu && (
        <SlotMenu
          at={slotMenu}
          onClose={() => setSlotMenu(null)}
          onPick={(t) => {
            setSlotMenu(null)
            setEditing(t)
          }}
        />
      )}
    </div>
  )
}

/**
 * Tapping an empty spot on the timeline: what to put there. Timed things at the tapped time first,
 * then things for the whole day, then events of each kind (pre-filled).
 */
function SlotMenu({ at, onClose, onPick }: { at: { start: Date; x: number; y: number }; onClose: () => void; onPick: (t: EditTarget) => void }) {
  // check-in kinds are logged, not scheduled
  const kinds = useStore((s) => s.eventKinds).filter((k) => !k.checkin)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const close = (e: PointerEvent) => !e.composedPath().includes(ref.current!) && onClose()
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    // after this tap finishes, so it doesn't close the menu it opened
    const t = setTimeout(() => document.addEventListener('pointerdown', close), 0)
    window.addEventListener('keydown', esc)
    return () => {
      clearTimeout(t)
      document.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', esc)
    }
  }, [onClose])
  const s = at.start
  const dayStart = new Date(s)
  dayStart.setHours(0, 0, 0, 0)
  const time = format(s, 'h:mm a')
  // keep the menu on screen, clear of the bottom tab bar: below the tap if it fits, else above, else as high as needed
  const W = 240
  const left = Math.max(8, Math.min(at.x - W / 2, window.innerWidth - W - 8))
  const [top, setTop] = useState(at.y + 12)
  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 0
    const nav = document.querySelector('.nav')?.getBoundingClientRect()
    const floor = nav && nav.top > window.innerHeight / 2 ? nav.top - 8 : window.innerHeight - 8
    let t = at.y + 12
    if (t + h > floor) t = at.y - 12 - h
    setTop(Math.max(8, Math.min(t, floor - h)))
  }, [at.y])
  const style: CSSProperties = { left, top }
  const item = (icon: string, label: string, t: EditTarget, sub?: string) => (
    <button className="menu-item" onClick={() => onPick(t)}>
      <span>
        <span aria-hidden className="slot-icon">
          {icon}
        </span>
        {label}
      </span>
      {sub && <span className="muted small">{sub}</span>}
    </button>
  )
  return createPortal(
    <div className="dropdown slot-menu" ref={ref} style={style} role="menu" aria-label={`Add at ${time}`}>
      <div className="slot-head muted small">{format(s, 'EEE MMM d')} · {time}</div>
      {item('🗓', 'Event', draftTarget(s, 60, [], 'event'), time)}
      {item('📋', 'Task', draftTarget(s, 30, [], 'task'), time)}
      <div className="slot-sep" />
      {item('☀️', 'All-day event', { ...draftTarget(dayStart, 60 * 24, [], 'event'), allDay: true })}
      {item('📝', 'Task for the day', { ...draftTarget(dayStart, 30, [], 'task'), anyTime: true }, 'any time')}
      {kinds.length > 0 && (
        <>
          <div className="slot-sep" />
          <div className="slot-head muted small">By kind</div>
          {kinds.map((k) => (
            <div key={k.id}>{item(k.icon, k.name, { ...draftTarget(s, 60, [], 'event'), eventKind: k.id, allowKindSwitch: false }, time)}</div>
          ))}
        </>
      )}
    </div>,
    document.body,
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

/**
 * Tasks without a time, for the all-day row: those due that day; looking at today, also any still
 * open from earlier days (overdue) and the ones you ticked off today. Open first, then by due date.
 */
function tasksForDay(entities: Entity[], day: Date): Entity[] {
  const key = format(day, 'yyyy-MM-dd')
  const viewingToday = isToday(day)
  return entities
    .filter((t) => t.typeId === 'task' && !taskTimes(t))
    .filter((t) => {
      const due = String(t.fields.due ?? '')
      if (due === key) return true
      if (viewingToday && !t.fields.done && due && due < key) return true
      if (viewingToday && t.fields.done && t.fields.completedAt && isToday(new Date(String(t.fields.completedAt)))) return true
      return false
    })
    .sort((a, b) => Number(!!a.fields.done) - Number(!!b.fields.done) || String(a.fields.due).localeCompare(String(b.fields.due)))
}

function ComingUp({ day }: { day: Date }) {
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
              {label} {days === 0 ? 'today' : `in ${days}d`}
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

/** Notes about a day, earliest first. */
function notesOnDay(entities: Entity[], day: Date): Entity[] {
  const from = startOfDay(day).getTime()
  const to = endOfDay(day).getTime()
  return entities
    .filter((e) => {
      if (!isNote(e)) return false
      const t = noteAt(e).getTime()
      return t >= from && t <= to
    })
    .sort((a, b) => noteAt(a).getTime() - noteAt(b).getTime())
}

/** The day's notes (a plan, a thought, what happened), and a box to add one. */
function DayNotes({ day }: { day: Date }) {
  const entities = useStore((s) => s.entities)
  const notes = notesOnDay(entities, day)
  // today: now; another day: that morning, where a plan goes
  const at = () => (isToday(day) ? new Date() : setHours(startOfDay(day), 8)).toISOString()
  return (
    <section className="card day-notes">
      <h3>Notes</h3>
      <NoteComposer key={day.getTime()} at={at} placeholder="Plan for the day, a thought, who to reach out to…" />
      {notes.length > 0 && <NoteList notes={notes} />}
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
