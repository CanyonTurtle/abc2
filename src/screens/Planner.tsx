import { allOccurrences, taskPreviews } from '../lib/repeat'
import { ScopeChoice, type Scope } from '../components/Repeat'
import {
  addDays,
  addMonths,
  addWeeks,
  differenceInCalendarDays,
  endOfDay,
  format,
  isToday,
  parseISO,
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
  type CSSProperties,
} from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { CalendarIcon } from '../components/Icons'
import { PeopleStack } from '../components/PeopleStack'
import { isCheckin } from '../lib/checkins'
import { personOf, stackSize } from '../lib/people'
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
import { SpaceBadge } from '../components/Spaces'
import { NewNoteModal, NoteModal } from '../components/Notes'
import { isNote, noteAt, noteLine } from '../lib/notes'
import { DEFAULT_PLANNER_HOURS, linkedIds, lookOf, typeOf, useOccurrences, useStore } from '../store'
import { eventStatus, kindOf, OUTCOME_LABEL, OUTCOME_MARK } from '../lib/outcomes'
import { occurrences } from '../lib/routines'
import { upcomingOccasions, yearsLabel } from '../lib/occasions'
import type { CalEvent, Entity, EventKind, Routine } from '../types'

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
  /** several tasks moved as one (today's overdue roll-up) */
  group?: Entity[]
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
  /** the last pointer position (to place the item again after the days turn under a still finger) */
  lastX?: number
  lastY?: number
  /** move/resize on the timeline; 'day': a chip from the all-day row, which only drops onto a day */
  mode: 'move' | 'resize' | 'day'
  /** the day (yyyy-MM-dd) under the pointer in the week strip or month grid: dropping reschedules there */
  dropDay?: string | null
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

/** A day's timeline items: events, tasks with a time slot, planning routines, and later repeats of repeating tasks. */
function itemsOn(
  midnight: number,
  dayEndFull: number,
  ctx: { events: CalEvent[]; entities: Entity[]; routines: Routine[]; eventKinds: EventKind[] },
): Item[] {
  const out: Item[] = []
  for (const ev of ctx.events) {
    // check-ins stay off the schedule (they're tallied on Today)
    if (isCheckin(ev, ctx.eventKinds)) continue
    const s = new Date(ev.start).getTime()
    const e = new Date(ev.end).getTime()
    if (s <= dayEndFull && e >= midnight) out.push({ key: 'e:' + ev.id, kind: 'event', id: ev.id, title: ev.title, start: s, end: e, event: ev })
  }
  for (const t of ctx.entities) {
    if (t.typeId !== 'task') continue
    const times = taskTimes(t)
    if (!times) continue
    const s = times.start.getTime()
    const e = times.end.getTime()
    if (s <= dayEndFull && e >= midnight) out.push({ key: 't:' + t.id, kind: 'task', id: t.id, title: t.title, start: s, end: e, task: t })
  }
  // planning routines, at their time
  for (const r of ctx.routines)
    for (const d of occurrences(r, new Date(midnight), new Date(dayEndFull))) {
      const s = d.getTime()
      out.push({ key: 'r:' + r.id + s, kind: 'event', id: r.id, title: r.name || 'Planning', start: s, end: s + (r.minutes ?? 30) * 60000, routine: r, period: format(d, 'yyyy-MM-dd') })
    }
  // later repeats of repeating tasks that have a time of day
  for (const t of ctx.entities) {
    if (t.typeId !== 'task' || !t.repeat || (!t.repeat.time && !t.fields.start)) continue
    const dur = (t.repeat.duration ?? (Number(t.fields.duration) || 30)) * 60000
    for (const d of taskPreviews(t, new Date(midnight), new Date(dayEndFull)))
      out.push({ key: 'p:' + t.id + d.getTime(), kind: 'task', id: t.id, title: t.title, start: d.getTime(), end: d.getTime() + dur, task: t, preview: true })
  }
  return out
}

export function Planner() {
  const [params, setParams] = useSearchParams()
  // The day shown lives here and in the URL (?d=): the URL updates a moment later than React state, so
  // reading only the URL drew the old day for a frame when a swipe settled. Links (?d=…) still set it.
  const paramD = params.get('d')
  const [dayKey, setDayKey] = useState(() => paramD ?? format(new Date(), 'yyyy-MM-dd'))
  const lastParam = useRef(paramD)
  useEffect(() => {
    if (paramD === lastParam.current) return
    lastParam.current = paramD
    if (paramD && paramD !== dayKey) setDayKey(paramD)
  }, [paramD]) // eslint-disable-line react-hooks/exhaustive-deps
  const day = parseISO(dayKey)
  const setDay = (d: Date) => {
    const k = format(d, 'yyyy-MM-dd')
    lastParam.current = k
    setDayKey(k)
    setParams({ d: k }, { replace: true })
  }

  const events = useOccurrences()
  const routines = useStore((s) => s.routines)
  const navigate = useNavigate()
  const eventKinds = useStore((s) => s.eventKinds)
  const entities = useStore((s) => s.entities)
  const types = useStore((s) => s.types)
  const links = useStore((s) => s.links)
  const upsertEvent = useStore((s) => s.upsertEvent)
  const updateEntity = useStore((s) => s.updateEntity)
  const updateEntities = useStore((s) => s.updateEntities)
  const toggleTask = useStore((s) => s.toggleTask)
  const [editing, setEditing] = useState<EditTarget | null>(null)
  const [openNote, setOpenNote] = useState<string | null>(null)
  const [newNoteAt, setNewNoteAt] = useState<Date | null>(null)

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

  // how many days side by side: 1 or 3 (pinch sideways, or the toggle; remembered on this device)
  const [visible, setVisibleState] = useState<1 | 3>(() => {
    try {
      return localStorage.getItem('casebook-days') === '3' ? 3 : 1
    } catch {
      return 1
    }
  })
  const setVisible = (n: 1 | 3) => {
    setVisibleState(n)
    try {
      localStorage.setItem('casebook-days', String(n))
    } catch {
      /* private mode: just this session */
    }
  }
  // The days drawn: those on screen with as many again either side, so a swipe finds them ready.
  const step = visible
  const paneDays = useMemo(() => Array.from({ length: visible + 2 * step }, (_, i) => addDays(day, i - step)), [dayKey, visible]) // eslint-disable-line react-hooks/exhaustive-deps
  const shownDays = paneDays.slice(step, step + visible)
  const panes = useMemo(
    () =>
      paneDays.map((d) => {
        const midnight = startOfDay(d).getTime()
        const dayEndFull = endOfDay(d).getTime()
        return { day: d, key: format(d, 'yyyy-MM-dd'), midnight, dayEndFull, items: itemsOn(midnight, dayEndFull, { events, entities, routines, eventKinds }), notes: notesOnDay(entities, d) }
      }),
    [paneDays, events, entities, routines, eventKinds],
  )
  // the first day on screen (for scrolling to a useful spot)
  const items = panes[step].items

  // The hours shown: your planner day (Settings), stretched to fit anything scheduled outside it.
  // Based on the saved items (not a drag in progress), so the timeline doesn't jump mid-drag.
  const hoursPref = useStore((s) => s.plannerHours)
  const { firstH, lastH } = useMemo(() => {
    let firstH = hoursPref?.start ?? DEFAULT_PLANNER_HOURS.start
    let lastH = hoursPref?.end ?? DEFAULT_PLANNER_HOURS.end
    // the same hours for every drawn day, so they line up (and a swipe doesn't jump)
    for (const p of panes) {
      for (const i of p.items) {
        if (i.event?.allDay) continue
        const s = Math.max(i.start, p.midnight)
        const e = Math.min(i.end, p.dayEndFull + 1)
        firstH = Math.min(firstH, Math.floor((s - p.midnight) / 3600000))
        lastH = Math.max(lastH, Math.ceil((e - p.midnight) / 3600000))
      }
      // notes too, so a note written late (or early) still has its marker
      for (const n of p.notes) {
        const h = (noteAt(n).getTime() - p.midnight) / 3600000
        firstH = Math.min(firstH, Math.floor(h))
        lastH = Math.max(lastH, Math.floor(h) + 1)
      }
    }
    return { firstH: Math.max(0, firstH), lastH: Math.min(24, Math.max(lastH, firstH + 1)) }
  }, [panes, hoursPref])
  const paneRange = (d: Date) => {
    const m = startOfDay(d).getTime()
    return { start: m + firstH * 3600000, end: m + lastH * 3600000 - 1 }
  }

  /* ---------- drag & resize ---------- */
  const dragRef = useRef<Drag | null>(null)
  const [preview, setPreview] = useState<{ key: string; start: number; end: number; mode: Drag['mode']; item: Item } | null>(null)
  const suppressClickUntil = useRef(0)
  // a drag is under way (for the strip's drop targets), and the day it would land on
  const [dragActive, setDragActive] = useState(false)
  const [dropHint, setDropHint] = useState<{ day: string; x: number; y: number; n?: number } | null>(null)
  // today's overdue tasks, three or more: one chip that expands (and drags them all)
  const [overdueOpen, setOverdueOpen] = useState(false)
  const bodyRef = useRef<HTMLDivElement>(null)
  // during a drag, the week or month the strip shows; holding the item over its ‹ › edges turns it
  const [stripAnchor, setStripAnchor] = useState<Date | null>(null)
  const flipRef = useRef<{ dir: number; timer: number } | null>(null)
  const stopFlip = () => {
    if (flipRef.current) clearTimeout(flipRef.current.timer)
    flipRef.current = null
  }
  const startFlip = (dir: number) => {
    if (flipRef.current?.dir === dir) return
    stopFlip()
    const turn = (delay: number) => {
      const timer = window.setTimeout(() => {
        setStripAnchor((a) => (strip === 'month' ? addMonths(a ?? day, dir) : addWeeks(a ?? day, dir)))
        if (dragRef.current?.pointerType !== 'mouse') navigator.vibrate?.(8)
        turn(700) // keep turning while it's held there
      }, delay)
      flipRef.current = { dir, timer }
    }
    turn(450)
  }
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

  const paneVpRef = useRef<HTMLDivElement>(null)
  /** The day on screen under x (with several days side by side). */
  const dayAtX = (x: number): Date => {
    const vp = paneVpRef.current?.getBoundingClientRect()
    if (!vp || visible === 1) return shownDays[0]
    const i = Math.floor((x - vp.left) / (vp.width / visible))
    return shownDays[Math.max(0, Math.min(visible - 1, i))]
  }
  const computeTimes = (d: Drag, clientX: number, clientY: number) => {
    const scroll = scrollRef.current?.scrollTop ?? 0
    const dy = clientY - d.y0 + (scroll - d.scroll0)
    const deltaMin = Math.round(((dy / HOUR_PX) * 60) / SNAP_MIN) * SNAP_MIN
    const delta = deltaMin * 60000
    const itemDay = startOfDay(new Date(d.item.start))
    if (d.mode === 'move') {
      // the day under the finger (another column, or another day the carousel turned to)
      const target = dayAtX(clientX)
      const r = paneRange(target)
      const dur = d.item.end - d.item.start
      let start = addDays(new Date(d.item.start + delta), differenceInCalendarDays(target, itemDay)).getTime()
      start = Math.max(r.start, Math.min(start, r.end + 1 - dur))
      return { start, end: start + dur }
    }
    const r = paneRange(itemDay)
    const end = Math.max(d.item.start + MIN_DUR * 60000, Math.min(d.item.end + delta, r.end + 1))
    return { start: d.item.start, end }
  }

  const activate = (d: Drag) => {
    d.active = true
    setDragActive(true)
    if (d.mode !== 'day') setPreview({ key: d.item.key, start: d.item.start, end: d.item.end, mode: d.mode, item: d.item })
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
    setDragActive(false)
    setDropHint(null)
    stopFlip()
    stopEdge()
    setStripAnchor(null)
    if (d.active) {
      suppressClickUntil.current = Date.now() + 400
      // dropped on a day in the strip: reschedule to that day
      if (commit && d.dropDay) {
        setPreview(null)
        rescheduleTo(d, d.dropDay)
        return
      }
      // after a long-press (moved or not), leave the handle out so it can be resized next
      if (d.pointerType !== 'mouse' && d.mode !== 'day') setArmed(d.item.key)
      if (commit && d.mode !== 'day' && (d.start !== d.item.start || d.end !== d.item.end)) {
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
              due: format(new Date(d.start), 'yyyy-MM-dd'),
            },
          })
        }
      }
    }
    setPreview(null)
  }

  /* ---------- hold a dragged event at the timeline's edge: the days turn under it, one at a time ---------- */
  const edgeRef = useRef<{ dir: number; timer: number } | null>(null)
  const [edge, setEdge] = useState(0)
  const stopEdge = () => {
    if (edgeRef.current) clearTimeout(edgeRef.current.timer)
    edgeRef.current = null
    setEdge(0)
  }
  const startEdge = (dir: number) => {
    if (edgeRef.current?.dir === dir) return
    stopEdge()
    setEdge(dir)
    const turn = (delay: number) => {
      const timer = window.setTimeout(() => {
        const d = dragRef.current
        if (!d) return stopEdge()
        // glide by one day, then show the days in place and put the item under the finger again
        const w = (paneVpRef.current?.getBoundingClientRect().width ?? 0) / visible
        setGliding(true)
        setSwipeX(-dir * w)
        window.setTimeout(() => {
          setGliding(false)
          setSwipeX(0)
          keepScroll.current = true
          setDayRef.current(addDays(dayRef.current, dir))
          if (d.pointerType !== 'mouse') navigator.vibrate?.(8)
          window.setTimeout(() => {
            if (dragRef.current === d && d.lastX !== undefined) handlers.current.move({ pointerId: d.pointerId, clientX: d.lastX, clientY: d.lastY } as PointerEvent)
          }, 40)
        }, 230)
        turn(700) // and again while it's held there
      }, delay)
      edgeRef.current = { dir, timer }
    }
    turn(450)
  }

  handlers.current.move = (e: PointerEvent) => {
    const d = dragRef.current
    if (!d || e.pointerId !== d.pointerId) return
    d.lastX = e.clientX
    d.lastY = e.clientY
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
    // over a day in the week strip or month grid: that's where it would go (the timeline stays put)
    const under = d.mode === 'resize' ? null : (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)
    const flip = under?.closest<HTMLElement>('[data-flip]')
    if (flip) startFlip(Number(flip.dataset.flip))
    else stopFlip()
    const over = under?.closest<HTMLElement>('[data-day]')
    d.dropDay = over?.dataset.day ?? null
    setDropHint(d.dropDay ? { day: d.dropDay, x: e.clientX, y: e.clientY, n: d.item.group?.length } : null)
    if (d.dropDay || flip || d.mode === 'day') {
      stopEdge()
      if (d.mode === 'move' && (d.start !== d.item.start || d.end !== d.item.end)) {
        d.start = d.item.start
        d.end = d.item.end
        setPreview({ key: d.item.key, start: d.start, end: d.end, mode: d.mode, item: d.item })
      }
      return
    }
    // at the timeline's left or right edge: the days turn under the dragged item
    if (d.mode === 'move') {
      const vp = paneVpRef.current?.getBoundingClientRect()
      if (vp && e.clientX < vp.left + 26) startEdge(-1)
      else if (vp && e.clientX > vp.right - 26) startEdge(1)
      else stopEdge()
    }
    // auto-scroll near the edges of the timeline
    const sc = scrollRef.current
    if (sc) {
      const r = sc.getBoundingClientRect()
      if (e.clientY < r.top + 40) sc.scrollTop -= 12
      else if (e.clientY > r.bottom - 40) sc.scrollTop += 12
    }
    const t = computeTimes(d, e.clientX, e.clientY)
    if (t.start !== d.start || t.end !== d.end) {
      d.start = t.start
      d.end = t.end
      setPreview({ key: d.item.key, start: t.start, end: t.end, mode: d.mode, item: d.item })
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
        fields: { ...t.fields, start: new Date(d.start).toISOString(), duration: minutes, due: format(new Date(d.start), 'yyyy-MM-dd') },
        repeat: scope === 'this' ? keep : { ...rule, time: format(d.start, 'HH:mm'), duration: minutes },
      })
    }
    setScopeAsk(null)
    setPreview(null)
  }

  /**
   * Dropped on another day: same time of day there. An event moves whole (a repeating one asks
   * "this or following"); a task takes the new due date (and its time slot, if it has one). A
   * repeating task moves just this one: the next is made when it's ticked off.
   */
  const rescheduleTo = (d: Drag, target: string) => {
    if (d.item.group) {
      // the overdue roll-up: every one of them takes that due date, in one change
      const patches: Record<string, Partial<Entity>> = {}
      for (const t of d.item.group) patches[t.id] = { fields: { ...t.fields, due: target } }
      updateEntities(patches)
      setOverdueOpen(false)
      return
    }
    const ev = d.item.event
    const t = d.item.task
    if (ev) {
      const s0 = new Date(ev.start)
      const delta = differenceInCalendarDays(parseISO(target), s0)
      if (!delta) return
      const start = addDays(s0, delta)
      const end = addDays(new Date(ev.end), delta)
      if (ev.seriesId) {
        setScopeAsk({ ...d, start: start.getTime(), end: end.getTime() })
        return
      }
      upsertEvent({ ...ev, start: start.toISOString(), end: end.toISOString() })
    } else if (t) {
      const fields: Entity['fields'] = { ...t.fields, due: target }
      if (t.fields.start) {
        const st = new Date(String(t.fields.start))
        const nd = parseISO(target)
        nd.setHours(st.getHours(), st.getMinutes(), 0, 0)
        fields.start = nd.toISOString()
      } else if (String(t.fields.due) === target) return
      updateEntity(t.id, { fields })
    }
  }

  const beginPointer = (e: ReactPointerEvent, item: Item, mode: Drag['mode']) => {
    if (e.button !== 0 || dragRef.current || item.preview || item.routine) return
    if ((e.target as HTMLElement).closest('.ev-check, input')) return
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

  // Pinch sideways on the timeline: fingers together shows three days, apart shows one.
  const setVisibleRef = useRef(setVisible)
  setVisibleRef.current = setVisible
  useEffect(() => {
    const el = bodyRef.current
    if (!el) return
    let pinch: { w0: number; done: boolean } | null = null
    const width = (e: globalThis.TouchEvent) => Math.abs(e.touches[0].clientX - e.touches[1].clientX)
    const start = (e: globalThis.TouchEvent) => {
      if (e.touches.length === 2) pinch = { w0: Math.max(20, width(e)), done: false }
    }
    const move = (e: globalThis.TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return
      e.preventDefault()
      const ratio = width(e) / pinch.w0
      if (pinch.done) return
      if (ratio < 0.7) setVisibleRef.current(3)
      else if (ratio > 1.4) setVisibleRef.current(1)
      else return
      pinch.done = true
      navigator.vibrate?.(8)
    }
    const end = (e: globalThis.TouchEvent) => {
      if (e.touches.length < 2) pinch = null
    }
    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('touchend', end)
    el.addEventListener('touchcancel', end)
    return () => {
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', end)
    }
  }, [])

  // While dragging on touch, stop the browser from scrolling the page/timeline.
  useEffect(() => {
    const el = bodyRef.current
    if (!el) return
    const block = (e: globalThis.TouchEvent) => {
      if (dragRef.current?.active) e.preventDefault()
    }
    el.addEventListener('touchmove', block, { passive: false })
    return () => el.removeEventListener('touchmove', block)
  }, [])
  useEffect(() => () => endDrag(false), []) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- misc ---------- */
  // open the timeline at a useful spot: an hour before now (today on screen), else just before the first item
  useEffect(() => {
    if (keepScroll.current) {
      keepScroll.current = false
      return
    }
    const first = panes[step]
    const firstItem = items.filter((it) => !it.event?.allDay).sort((a, b) => a.start - b.start)[0]
    const nowH = (Date.now() - startOfDay(new Date()).getTime()) / 3600000
    const h = shownDays.some((d) => isToday(d)) ? nowH - 1 : firstItem ? (firstItem.start - first.midnight) / 3600000 - 0.5 : firstH
    scrollRef.current?.scrollTo({ top: Math.max(0, (h - firstH) * HOUR_PX) })
  }, [dayKey, visible]) // eslint-disable-line react-hooks/exhaustive-deps

  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000)
    return () => clearInterval(t)
  }, [])

  const onGridClick = (e: MouseEvent<HTMLDivElement>, paneStart: number, paneKey: string) => {
    if (Date.now() < suppressClickUntil.current) return
    if ((e.target as HTMLElement).closest('.event, .note-mark')) return
    const rect = e.currentTarget.getBoundingClientRect()
    const y = e.clientY - rect.top
    const halfHours = Math.floor(y / (HOUR_PX / 2))
    const start = new Date(paneStart + halfHours * 30 * 60000)
    setSlotMenu({ start, x: e.clientX, y: e.clientY, top: halfHours * (HOUR_PX / 2), pane: paneKey })
  }
  const [slotMenu, setSlotMenu] = useState<{ start: Date; x: number; y: number; top: number; pane: string } | null>(null)

  const openItem = (item: Item) => {
    if (Date.now() < suppressClickUntil.current) return
    if (item.routine) return navigate(`/routines/${item.routine.id}?period=${item.period}`)
    setEditing(item.event ? eventTarget(item.event) : taskTarget(item.task!))
  }

  const entityById = (id: string) => entities.find((x) => x.id === id)
  const allDayPeople = (it: Item) => (it.event?.entityIds ?? []).map(entityById).filter((x): x is Entity => x?.typeId === 'person')
  // a task's assignee shows as their face on it
  const assigneeOf = (it: Item) => (it.task ? personOf(entities, it.task.fields.assignee) : undefined)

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
  /** One drawn day: its all-day row (events, birthdays, tasks, repeats ahead) and its timed items, laid out. */
  const views = panes.map((p) => {
    const allDay = p.items.filter((i) => i.event?.allDay)
    // birthdays and important dates show up on their day, unless there's already an all-day event for it
    const birthdays = upcomingOccasions(entities, types, p.day, 0).filter(
      (o) => !allDay.some((i) => i.event?.entityIds.includes(o.entity.id) && i.title.toLowerCase().includes(o.text.toLowerCase())),
    )
    // tasks without a time live in the all-day row: due this day (and, today, any still open from before)
    const tasks = tasksForDay(entities, p.day)
    const overdue = tasks.filter((t) => !t.fields.done && String(t.fields.due) < p.key)
    const previews = entities.filter(
      (t) => t.typeId === 'task' && t.repeat && !t.repeat.time && !t.fields.start && !t.fields.done && taskPreviews(t, startOfDay(p.day), endOfDay(p.day)).length > 0,
    )
    const r = paneRange(p.day)
    // the item being dragged is drawn where it would land (maybe another day's column)
    const timedItems = p.items.filter((i) => !i.event?.allDay && i.key !== preview?.key)
    if (preview && preview.mode !== 'day' && preview.start >= p.midnight && preview.start <= p.dayEndFull) timedItems.push({ ...preview.item, start: preview.start, end: preview.end })
    return { ...p, allDay, birthdays, tasks, overdue, rolledUp: overdue.length >= 3, previews, dayStart: r.start, dayEnd: r.end, timed: layout(timedItems, r.start, r.end) }
  })
  type View = (typeof views)[number]
  const taskColor = (t: Entity) => {
    const lead = linkedIds(links, t.id).map(entityById).find((x) => x && x.typeId !== 'task' && !isNote(x))
    return t.color || (lead ? lookOf(types, lead).color : typeOf(types, 'task').color)
  }

  /* ---------- swipe between days: the timeline follows the finger, then glides to the next days ---------- */
  const [swipeX, setSwipeX] = useState(0)
  const keepScroll = useRef(false)
  const [gliding, setGliding] = useState(false)
  const glideTimer = useRef(0)
  /** Finish a swipe: glide on by `n` days (any number up to a screenful, or back with 0), then show them in place. */
  const settle = (n: number) => {
    const paneW = (paneVpRef.current?.getBoundingClientRect().width ?? 0) / visible
    setGliding(true)
    setSwipeX(-n * paneW)
    clearTimeout(glideTimer.current)
    glideTimer.current = window.setTimeout(() => {
      setGliding(false)
      setSwipeX(0)
      if (n) {
        // swiping keeps the time of day you were looking at
        keepScroll.current = true
        setDayRef.current(addDays(dayRef.current, n))
      }
    }, 230)
  }
  /**
   * How many days a swipe of `dx` px lands on: the nearest day, a quarter of a column past it already
   * counting (with three days, any day can be the first); a quick flick moves at least one.
   */
  const daysFor = (dx: number, fast: boolean) => {
    const paneW = Math.max(1, (paneVpRef.current?.getBoundingClientRect().width ?? 300) / visible)
    const raw = -dx / paneW
    let n = Math.trunc(raw) + (Math.abs(raw % 1) > 0.25 ? Math.sign(raw) : 0)
    if (!n && fast && Math.abs(dx) > 30) n = dx < 0 ? 1 : -1
    return Math.max(-step, Math.min(step, n))
  }
  const daysForRef = useRef(daysFor)
  daysForRef.current = daysFor
  const dayRef = useRef(day)
  dayRef.current = day
  const setDayRef = useRef(setDay)
  setDayRef.current = setDay
  const settleRef = useRef(settle)
  settleRef.current = settle
  useEffect(() => {
    const el = bodyRef.current
    if (!el) return
    let sw: { x0: number; y0: number; t0: number; axis: 'x' | 'y' | null; dx: number } | null = null
    const start = (e: globalThis.TouchEvent) => {
      sw = e.touches.length === 1 ? { x0: e.touches[0].clientX, y0: e.touches[0].clientY, t0: Date.now(), axis: null, dx: 0 } : null
    }
    const move = (e: globalThis.TouchEvent) => {
      if (!sw || e.touches.length !== 1 || dragRef.current?.active) {
        sw = null
        return
      }
      const dx = e.touches[0].clientX - sw.x0
      const dy = e.touches[0].clientY - sw.y0
      // sideways or up-and-down: decided once, after a few pixels
      if (!sw.axis) {
        if (Math.hypot(dx, dy) < 8) return
        sw.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
      }
      if (sw.axis !== 'x') return
      e.preventDefault()
      sw.dx = dx
      setSwipeX(dx)
    }
    const end = () => {
      if (!sw || sw.axis !== 'x') {
        sw = null
        return
      }
      const speed = Math.abs(sw.dx) / Math.max(1, Date.now() - sw.t0)
      settleRef.current(daysForRef.current(sw.dx, speed > 0.45))
      suppressClickUntil.current = Date.now() + 300
      sw = null
    }
    // a trackpad's sideways swipe does the same
    let wheel = 0
    let wheelTimer = 0
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || dragRef.current?.active) return
      e.preventDefault()
      wheel -= e.deltaX
      setSwipeX(wheel)
      clearTimeout(wheelTimer)
      wheelTimer = window.setTimeout(() => {
        settleRef.current(daysForRef.current(wheel, false))
        wheel = 0
      }, 120)
    }
    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('touchend', end)
    el.addEventListener('touchcancel', end)
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', end)
      el.removeEventListener('wheel', onWheel)
    }
  }, [])
  // the drawn days side by side: the track is shifted so the days on screen show (plus a swipe in progress)
  const paneStyle = { flex: `0 0 ${100 / visible}%` }
  const trackStyle = {
    transform: `translateX(calc(${(-100 * step) / visible}% + ${swipeX}px))`,
    transition: gliding ? 'transform 0.22s cubic-bezier(0.2, 0.7, 0.3, 1)' : 'none',
  }
  /*
   * The all-day row is as tall as the days in view need (those on screen, and any sliding in during a
   * swipe), and its height glides when that changes, instead of jumping as the days settle.
   */
  const topVpRef = useRef<HTMLDivElement>(null)
  const [topH, setTopH] = useState<number | null>(null)
  const [, setTopTick] = useState(0)
  useLayoutEffect(() => {
    const vp = topVpRef.current
    if (!vp) return
    const paneW = vp.getBoundingClientRect().width / visible
    let h = 0
    views.forEach((pv, i) => {
      const left = (i - step) * paneW + swipeX
      if (left + paneW <= 1 || left >= vp.getBoundingClientRect().width - 1) return
      const el = vp.querySelector<HTMLElement>(`[data-top="${pv.key}"]`)
      if (el) h = Math.max(h, el.offsetHeight)
    })
    if (h && h !== topH) setTopH(h)
  })
  // a chip added, ticked or wrapping differently: measure again
  useEffect(() => {
    const vp = topVpRef.current
    if (!vp || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setTopTick((t) => t + 1))
    vp.querySelectorAll('.pane-top-in').forEach((el) => ro.observe(el))
    return () => ro.disconnect()
  }, [dayKey, visible])
  const shownKeys = new Set(shownDays.map((d) => format(d, 'yyyy-MM-dd')))
  const onScreen = (key: string) => shownKeys.has(key)
  // days drawn ahead for a swipe aren't there yet for screen readers or the keyboard
  const offScreenProps = (key: string) => (onScreen(key) ? {} : { 'aria-hidden': true, inert: true })
  const renderTop = (pv: View) => (
    <>
      {visible > 1 && (
        <button
          className="pane-head"
          onClick={() => {
            setDay(pv.day)
            setVisible(1)
          }}
          aria-label={`Show ${format(pv.day, 'EEEE MMMM d')} on its own`}
        >
          {format(pv.day, 'EEE d')}
        </button>
      )}
            {pv.birthdays.map((o) => (
              <Link key={'oc:' + o.key} className="all-day-ev birthday" to={`/entities/${o.entity.id}`} style={{ '--c': lookOf(types, o.entity).color } as CSSProperties}>
                {o.icon} {o.birthday ? o.entity.title : `${o.text} · ${o.entity.title}`}
                {yearsLabel(o) ? <span className="muted"> · {yearsLabel(o)}</span> : null}
              </Link>
            ))}
            {pv.allDay.map((it) => (
              <button
                key={it.key}
                className="all-day-ev"
                onClick={() => openItem(it)}
                onPointerDown={(e) => beginPointer(e, it, 'day')}
                onContextMenu={(e) => e.preventDefault()}
              >
                {it.title}
                {allDayPeople(it).length >= 2 && <PeopleStack people={allDayPeople(it)} />}
                {assigneeOf(it) && <PeopleStack people={[assigneeOf(it)!]} />}
              </button>
            ))}
            {pv.rolledUp && (
              <button
                className={'all-day-task overdue rollup' + (overdueOpen ? ' open' : '')}
                aria-expanded={overdueOpen}
                aria-label={`${pv.overdue.length} overdue tasks: ${overdueOpen ? 'hide' : 'show'} them`}
                onClick={() => Date.now() >= suppressClickUntil.current && setOverdueOpen((o) => !o)}
                onPointerDown={(e) =>
                  beginPointer(e, { key: 'overdue', kind: 'task', id: 'overdue', title: `${pv.overdue.length} overdue`, start: pv.midnight, end: pv.midnight, group: pv.overdue }, 'day')
                }
                onContextMenu={(e) => e.preventDefault()}
              >
                ⚠ {pv.overdue.length} overdue <span aria-hidden>{overdueOpen ? '▾' : '▸'}</span>
              </button>
            )}
            {pv.tasks.map((t) => {
              const overdue = !t.fields.done && String(t.fields.due) < pv.key
              if (overdue && pv.rolledUp && !overdueOpen) return null
              return (
                <span
                  key={t.id}
                  className={'all-day-task' + (t.fields.done ? ' done' : '') + (overdue ? ' overdue' : '')}
                  style={{ '--c': taskColor(t) } as CSSProperties}
                  onPointerDown={(e) => beginPointer(e, { key: 'u:' + t.id, kind: 'task', id: t.id, title: t.title, start: pv.midnight, end: pv.midnight, task: t }, 'day')}
                  onContextMenu={(e) => e.preventDefault()}
                >
                  <input
                    type="checkbox"
                    className="task-check"
                    checked={!!t.fields.done}
                    onChange={() => toggleTask(t.id)}
                    aria-label={`Mark ${t.title} ${t.fields.done ? 'not done' : 'done'}`}
                  />
                  <button onClick={() => Date.now() >= suppressClickUntil.current && setEditing(taskTarget(t, pv.day))}>
                    {t.icon && <span aria-hidden>{t.icon} </span>}
                    {t.title}
                    {overdue && <span className="all-day-due"> · {format(parseISO(String(t.fields.due)), 'MMM d')}</span>}
                  </button>
                </span>
              )
            })}
            {pv.previews.map((t) => (
              <button
                key={'p' + t.id}
                className="all-day-task preview"
                onClick={() => setEditing(taskTarget(t, pv.day))}
                title="A later repeat: opens the current task; this one is created when it's ticked off"
              >
                <span aria-hidden>↻</span> {t.title}
              </button>
            ))}
            <button className="all-day-add" onClick={() => setEditing({ ...draftTarget(startOfDay(pv.day), 30, [], 'task'), anyTime: true })}>
              ＋ Task
            </button>
    </>
  )
  const renderGrid = (pv: View) => (
    <>
                {slotMenu?.pane === pv.key && <div className="slot-ghost" style={{ top: slotMenu.top, height: HOUR_PX }} aria-hidden />}
                {Array.from({ length: lastH - firstH }, (_, i) => (
                  <div key={i} className="hour-line" style={{ top: i * HOUR_PX }} />
                ))}
                {isToday(pv.day) && now.getTime() >= pv.dayStart && now.getTime() <= pv.dayEnd && (
                  <div className="now-line" style={{ top: ((now.getTime() - pv.dayStart) / 3600000) * HOUR_PX }} />
                )}
                {pv.notes.map((n) => {
                  const t = noteAt(n).getTime()
                  if (t < pv.dayStart || t > pv.dayEnd) return null
                  return (
                    <button
                      key={n.id}
                      className="note-mark"
                      style={{ top: ((t - pv.dayStart) / 3600000) * HOUR_PX }}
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
                {pv.timed.map(({ item, top, height, col, cols }) => {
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
                      {group ? (
                        <PeopleStack people={people} className="ev-people" />
                      ) : (
                        assigneeOf(item) && <PeopleStack people={[assigneeOf(item)!]} className="ev-people" />
                      )}
                      {(finePointer || armed === item.key) && !item.preview && !item.routine && (
                        <span className="ev-resize" aria-hidden onPointerDown={(e) => beginPointer(e, item, 'resize')} />
                      )}
                    </div>
                  )
                })}
    </>
  )

  return (
    <div className="screen planner">
      <div className="planner-bar">
        <label className={'date-jump btn' + (isToday(day) ? ' is-today' : '')} title="Pick a day">
          <CalendarIcon />
          <span>{isToday(day) ? 'Today' : format(day, day.getFullYear() === new Date().getFullYear() ? 'EEE, MMM d' : 'EEE, MMM d, yyyy')}</span>
          <input type="date" aria-label="Pick a day" value={dayKey} onChange={(e) => e.target.value && setDay(parseISO(e.target.value))} />
        </label>
        <StripToggle mode={strip} onChange={setStrip} />
        <div className="seg days-toggle" role="radiogroup" aria-label="Days shown">
          <button role="radio" aria-checked={visible === 1} className={visible === 1 ? 'sel' : ''} onClick={() => setVisible(1)}>
            Day
          </button>
          <button role="radio" aria-checked={visible === 3} className={visible === 3 ? 'sel' : ''} onClick={() => setVisible(3)}>
            3 days
          </button>
        </div>
      </div>

      {strip === 'month' ? (
        <MonthGrid day={day} onPick={setDay} dragging={dragActive} dropDay={dropHint?.day} anchor={stripAnchor} range={[...shownKeys]} />
      ) : (
        <WeekStrip day={day} onPick={setDay} dragging={dragActive} dropDay={dropHint?.day} anchor={stripAnchor} range={[...shownKeys]} />
      )}
      {dropHint && (
        <div className="drop-hint" style={{ left: dropHint.x, top: dropHint.y }} aria-hidden>
          Move {dropHint.n ? `${dropHint.n} tasks ` : ''}to {format(parseISO(dropHint.day), 'EEE, MMM d')}
        </div>
      )}

      <div className="planner-body" ref={bodyRef}>
        <section className={'timeline-card card days-' + visible + (edge ? (edge < 0 ? ' edge-prev' : ' edge-next') : '')}>
          {/* each day's all-day row (and, with several days, its name); the hours column's width on the left */}
          <div className="pane-row">
            <div className="hours-gap" />
            <div className="pane-vp" ref={topVpRef} style={topH !== null ? { height: topH } : undefined}>
              <div className="pane-track" style={trackStyle}>
                {views.map((pv) => (
                  <div
                    key={pv.key}
                    className={'all-day pane-top' + (isToday(pv.day) ? ' is-today' : '') + (onScreen(pv.key) ? ' on-screen' : ' off-screen')}
                    style={paneStyle}
                    {...offScreenProps(pv.key)}
                  >
                    <div className="pane-top-in" data-top={pv.key}>
                      {renderTop(pv)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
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
              <div className="pane-vp" ref={paneVpRef}>
                <div className="pane-track" style={trackStyle}>
                  {views.map((pv) => (
                    <div
                      key={pv.key}
                      className={'grid' + (onScreen(pv.key) ? ' on-screen' : ' off-screen')}
                      data-pane-day={pv.key}
                      style={paneStyle}
                      onClick={(e) => onGridClick(e, pv.dayStart, pv.key)}
                      {...offScreenProps(pv.key)}
                    >
                      {renderGrid(pv)}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {editing && <PlanItemEditor target={editing} onClose={() => setEditing(null)} />}
      {openNote && <NoteModal id={openNote} onClose={() => setOpenNote(null)} />}
      {newNoteAt && <NewNoteModal at={newNoteAt} onClose={() => setNewNoteAt(null)} />}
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
          onNote={(at) => {
            setSlotMenu(null)
            setNewNoteAt(at)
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
function SlotMenu({
  at,
  onClose,
  onPick,
  onNote,
}: {
  at: { start: Date; x: number; y: number }
  onClose: () => void
  onPick: (t: EditTarget) => void
  onNote: (at: Date) => void
}) {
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
      <button className="menu-item" onClick={() => onNote(s)}>
        <span>
          <span aria-hidden className="slot-icon">
            📝
          </span>
          Note
        </span>
        <span className="muted small">{time}</span>
      </button>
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

/**
 * Tasks without a time, for the all-day row: those due that day, done or not (the Planner is a
 * calendar: a task is on its day); looking at today, also any still open from earlier days
 * (overdue, so they can be dragged on). Open first, then by due date.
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
      return false
    })
    .sort((a, b) => Number(!!a.fields.done) - Number(!!b.fields.done) || String(a.fields.due).localeCompare(String(b.fields.due)))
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


