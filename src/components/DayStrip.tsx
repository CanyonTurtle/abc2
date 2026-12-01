import { taskPreviews } from '../lib/repeat'
import { addDays, differenceInCalendarDays, differenceInCalendarMonths, endOfMonth, format, isSameDay, isSameMonth, isToday, startOfMonth, startOfWeek } from 'date-fns'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject, type TouchEvent } from 'react'
import { WEEK_OPTS } from '../lib/goals'
import { kindOf } from '../lib/outcomes'
import { isCheckin } from '../lib/checkins'
import { DEFAULT_PLANNER_HOURS, linkedIds, lookOf, typeOf, useOccurrences, useStore } from '../store'

export type StripMode = 'week' | 'month'

interface Bar {
  /** 0–1 within the planner hours */
  top: number
  height: number
  color: string
}
interface DayMini {
  bars: Bar[]
  allDay: string[]
}

const key = (d: Date) => format(d, 'yyyy-MM-dd')

/**
 * The day's plan in miniature: one translucent bar per timed event or task, placed by time of day
 * within your planner hours and colored like on the timeline; all-day items as strips at the top.
 * Built for all visible days in one pass.
 */
function useMinis(days: Date[]): Map<string, DayMini> {
  const events = useOccurrences()
  const entities = useStore((s) => s.entities)
  const links = useStore((s) => s.links)
  const types = useStore((s) => s.types)
  const kinds = useStore((s) => s.eventKinds)
  const hours = useStore((s) => s.plannerHours) ?? DEFAULT_PLANNER_HOURS
  return useMemo(() => {
    const out = new Map<string, DayMini>()
    for (const d of days) out.set(key(d), { bars: [], allDay: [] })
    const span = (hours.end - hours.start) * 60
    const place = (start: Date, end: Date, color: string) => {
      const m = out.get(key(start))
      if (!m) return
      const s = start.getHours() * 60 + start.getMinutes() - hours.start * 60
      const e = (isSameDay(start, end) ? end.getHours() * 60 + end.getMinutes() : 24 * 60) - hours.start * 60
      const top = Math.max(0, Math.min(1, s / span))
      const bottom = Math.max(0, Math.min(1, e / span))
      // keep things outside the planner hours visible as a sliver at the edge
      m.bars.push({ top: Math.min(top, 0.97), height: Math.max(bottom - top, 0.04), color })
    }
    const byId = new Map(entities.map((e) => [e.id, e]))
    const leadColor = (ids: string[]) => {
      const first = ids.map((id) => byId.get(id)).find((e) => e && e.typeId !== 'task' && e.typeId !== 'note')
      return first ? lookOf(types, first).color : undefined
    }
    for (const ev of events) {
      if (ev.outcome === 'cancelled' || ev.outcome === 'missed' || isCheckin(ev, kinds)) continue
      const color = kindOf(kinds, ev.kind)?.color || leadColor(ev.entityIds) || 'var(--accent)'
      const start = new Date(ev.start)
      const end = new Date(ev.end)
      if (ev.allDay) {
        for (let d = start; d <= end; d = addDays(d, 1)) out.get(key(d))?.allDay.push(color)
      } else place(start, end, color)
    }
    for (const t of entities) {
      if (t.typeId !== 'task' || !t.fields.start) continue
      const start = new Date(String(t.fields.start))
      const end = new Date(start.getTime() + (Number(t.fields.duration) || 30) * 60000)
      place(start, end, t.color || leadColor(linkedIds(links, t.id)) || typeOf(types, 'task').color)
    }
    // later repeats of repeating tasks with a time of day
    if (days.length) {
      const from = days[0]
      const to = addDays(days[days.length - 1], 1)
      for (const t of entities) {
        if (t.typeId !== 'task' || !t.repeat || (!t.repeat.time && !t.fields.start)) continue
        const dur = (t.repeat.duration ?? (Number(t.fields.duration) || 30)) * 60000
        const color = t.color || leadColor(linkedIds(links, t.id)) || typeOf(types, 'task').color
        for (const d of taskPreviews(t, from, to)) place(d, new Date(d.getTime() + dur), color)
      }
    }
    return out
  }, [days, events, entities, links, types, kinds, hours.start, hours.end])
}

function Mini({ m }: { m?: DayMini }) {
  if (!m || (!m.bars.length && !m.allDay.length)) return null
  return (
    <span className="day-mini" aria-hidden>
      {m.allDay.slice(0, 3).map((c, i) => (
        <i key={'a' + i} className="mini-allday" style={{ '--c': c, top: `${i * 3}px` } as CSSProperties} />
      ))}
      {m.bars.map((b, i) => (
        <i key={i} style={{ '--c': b.color, top: `${b.top * 100}%`, height: `${b.height * 100}%` } as CSSProperties} />
      ))}
    </span>
  )
}

const busyLabel = (m?: DayMini) => {
  const n = (m?.bars.length ?? 0) + (m?.allDay.length ?? 0)
  return n ? `, ${n} item${n === 1 ? '' : 's'}` : ''
}

/* ---------- the gliding highlight ---------- */

interface Box {
  left: number
  top: number
  width: number
  height: number
}

/**
 * Where each day button sits inside `ref`, measured again whenever `dep` (the days drawn) or the size
 * changes. `fresh`: the days changed since the last time things were drawn, so the highlight should
 * be put in place, not glide there from where the old days were.
 */
function useBoxes(ref: RefObject<HTMLElement | null>, dep: string): { boxes: Box[]; fresh: boolean } {
  const [m, setM] = useState<{ boxes: Box[]; dep: string }>({ boxes: [], dep: '' })
  const drawn = useRef('')
  const measure = () => {
    const el = ref.current
    if (!el) return
    // relative to the container's own box, so a transform on it (a swipe under way) cancels out
    const r = el.getBoundingClientRect()
    const boxes = [...el.querySelectorAll<HTMLElement>('[data-day]')].map((b) => {
      const q = b.getBoundingClientRect()
      return { left: q.left - r.left - el.clientLeft, top: q.top - r.top - el.clientTop, width: q.width, height: q.height }
    })
    setM({ boxes, dep })
  }
  useLayoutEffect(measure, [dep]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let size = ''
    const ro = new ResizeObserver(() => {
      const now = `${el.clientWidth}x${el.clientHeight}`
      if (now === size) return
      size = now
      drawn.current = '' // a new size: put it in place
      measure()
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const fresh = m.dep !== dep || drawn.current !== m.dep
  useEffect(() => {
    drawn.current = m.dep
  })
  return { boxes: m.boxes, fresh }
}

/**
 * The highlight's place for a fractional day index `f` (between two days while a swipe is under way),
 * `span` days wide when they sit in a row; null when it's off the days drawn.
 */
function boxAt(boxes: Box[], f: number, span = 1): Box | null {
  if (!boxes.length || f < -0.5 || f > boxes.length - 0.5) return null
  const at = (x: number): Box => {
    const i = Math.max(0, Math.min(boxes.length - 1, Math.floor(x)))
    const a = boxes[i]
    const b = boxes[Math.min(boxes.length - 1, i + 1)]
    const t = Math.max(0, Math.min(1, x - i))
    // to the next row: glide only within the row, then step down (no diagonal)
    if (b.top !== a.top) return t < 0.5 ? a : b
    return { left: a.left + (b.left - a.left) * t, top: a.top, width: a.width + (b.width - a.width) * t, height: a.height }
  }
  const a = at(f)
  if (span <= 1) return a
  const z = at(f + span - 1)
  return z.top === a.top ? { ...a, width: z.left + z.width - a.left } : a
}

/** How the planner's timeline is moving: days swiped so far (fractional), and whether it's gliding home. */
export interface StripShift {
  days: number
  gliding: boolean
}

/**
 * The outline around the day (or days) you're looking at: one element that glides from day to day
 * with a spring when you pick one, follows the timeline while you swipe it, and rides along when the
 * week or month moves.
 */
function SelBox({ box, mode }: { box: Box | null; mode: 'spring' | 'follow' | 'glide' | 'jump' }) {
  if (!box) return null
  return <span className={'day-sel ' + mode} style={{ left: box.left, top: box.top, width: box.width, height: box.height }} aria-hidden />
}

/**
 * While an event or task is being dragged, every day is a drop target (`data-day`) and the one under
 * the pointer (`dropDay`) is highlighted: dropping there reschedules it (see the Planner).
 */
interface DropProps {
  dragging?: boolean
  dropDay?: string | null
  /** during a drag, the week or month shown (turned by holding the item over the ‹ › edges) */
  anchor?: Date | null
  /** the days on screen in the Planner (several, in its 3-day view) */
  range?: string[]
}

/** While dragging: hold the item over an edge to turn to the previous or next week (or month). */
function FlipEdges({ show }: { show?: boolean }) {
  if (!show) return null
  return (
    <>
      <span className="strip-flip prev" data-flip="-1" aria-hidden>
        ‹
      </span>
      <span className="strip-flip next" data-flip="1" aria-hidden>
        ›
      </span>
    </>
  )
}

export function WeekStrip({ day, onPick, dragging, dropDay, anchor, range, shift }: { day: Date; onPick: (d: Date) => void; shift?: StripShift } & DropProps) {
  const start = startOfWeek(anchor ?? day, WEEK_OPTS)
  // the week on screen with the one before and after drawn either side, so a swipe finds them ready
  const days = useMemo(() => Array.from({ length: 21 }, (_, i) => addDays(start, i - 7)), [start.getTime()]) // eslint-disable-line react-hooks/exhaustive-deps
  const minis = useMinis(days)
  const [dx, setDx] = useState(0)
  const [gliding, setGliding] = useState(false)
  const sw = useRef<{ x0: number; y0: number; t0: number; axis: 'x' | 'y' | null } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const own = useRef(false)
  const settle = (dir: -1 | 0 | 1) => {
    const w = ref.current?.getBoundingClientRect().width ?? 0
    setGliding(true)
    setDx(dir ? -dir * w : 0)
    window.setTimeout(() => {
      setGliding(false)
      setDx(0)
      // the same weekday, a week on or back
      own.current = !!dir
      if (dir) onPick(addDays(day, dir * 7))
    }, 230)
  }
  // the week changed some other way (the timeline swiped into it, a date picked): slide it in
  const startKey = key(start)
  const prevStart = useRef(start)
  const weekJumped = prevStart.current.getTime() !== start.getTime()
  useLayoutEffect(() => {
    const diff = Math.round(differenceInCalendarDays(start, prevStart.current) / 7)
    prevStart.current = start
    if (own.current || !diff) return void (own.current = false)
    const w = ref.current?.getBoundingClientRect().width ?? 0
    setGliding(false)
    setDx(Math.sign(diff) * w)
    const raf = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        setGliding(true)
        setDx(0)
        window.setTimeout(() => setGliding(false), 300)
      }),
    )
    return () => cancelAnimationFrame(raf)
  }, [startKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const { boxes, fresh } = useBoxes(track, startKey)
  const live = shift && shift.days !== 0
  const sel = boxAt(boxes, differenceInCalendarDays(day, days[0]) + (shift?.days ?? 0), range?.length ?? 1)
  const selMode = weekJumped || fresh ? 'jump' : live ? (shift.gliding ? 'glide' : 'follow') : 'spring'
  const weeks = [0, 1, 2].map((w) => days.slice(w * 7, w * 7 + 7))
  return (
    <div
      ref={ref}
      className={'week-strip' + (dragging ? ' dragging' : '')}
      onTouchStart={(e: TouchEvent) => {
        if (dragging || e.touches.length !== 1) return
        sw.current = { x0: e.touches[0].clientX, y0: e.touches[0].clientY, t0: Date.now(), axis: null }
      }}
      onTouchMove={(e: TouchEvent) => {
        const s = sw.current
        if (!s || dragging) return
        const x = e.touches[0].clientX - s.x0
        const y = e.touches[0].clientY - s.y0
        if (!s.axis) {
          if (Math.hypot(x, y) < 8) return
          s.axis = Math.abs(x) > Math.abs(y) ? 'x' : 'y'
        }
        if (s.axis === 'x') setDx(x)
      }}
      onTouchEnd={() => {
        const s = sw.current
        sw.current = null
        if (!s || s.axis !== 'x') return
        const w = ref.current?.getBoundingClientRect().width ?? 300
        const speed = Math.abs(dx) / Math.max(1, Date.now() - s.t0)
        settle(Math.abs(dx) > w * 0.25 || (speed > 0.45 && Math.abs(dx) > 30) ? (dx < 0 ? 1 : -1) : 0)
      }}
    >
      <FlipEdges show={dragging} />
      <div ref={track} className="wk-track" style={{ transform: `translateX(calc(-100% + ${dx}px))`, transition: gliding ? 'transform 0.26s cubic-bezier(0.2, 0.7, 0.3, 1)' : 'none' }}>
        <SelBox box={sel} mode={selMode} />
        {weeks.map((week, wi) => (
          <div key={key(week[0])} className={'wk-week' + (wi === 1 ? ' on-screen' : ' off-screen')} {...(wi === 1 ? {} : { 'aria-hidden': true, inert: true })}>
            {week.map((d) => {
              const m = minis.get(key(d))
              return (
                <button
                  key={key(d)}
                  className={'wk-day' + (isSameDay(d, day) ? ' sel' : range?.includes(key(d)) ? ' in-range' : '') + (isToday(d) ? ' today' : '') + (dropDay === key(d) ? ' drop' : '')}
                  data-day={key(d)}
                  onClick={() => Math.abs(dx) < 4 && onPick(d)}
                  aria-label={format(d, 'EEEE MMMM d') + busyLabel(m)}
                >
                  <Mini m={m} />
                  <span className="wk-dow">{format(d, 'EEE')}</span>
                  <span className="wk-num">{format(d, 'd')}</span>
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

/** The whole month (Monday-first weeks); swipe sideways to change month. */
export function MonthGrid({ day: selected, onPick, dragging, dropDay, anchor, range, shift }: { day: Date; onPick: (d: Date) => void; shift?: StripShift } & DropProps) {
  // the month shown: the selected day's, or the one turned to during a drag
  const day = anchor ?? selected
  const first = startOfWeek(startOfMonth(day), WEEK_OPTS)
  const last = endOfMonth(day)
  const weeks = Math.ceil((last.getTime() - first.getTime() + 864e5) / (7 * 864e5))
  const days = useMemo(() => Array.from({ length: weeks * 7 }, (_, i) => addDays(first, i)), [first.getTime(), weeks]) // eslint-disable-line react-hooks/exhaustive-deps
  const minis = useMinis(days)
  const ref = useRef<HTMLDivElement>(null)
  // the month follows the finger, then slides out and the next one slides in
  const sw = useRef<{ x0: number; y0: number; t0: number; axis: 'x' | 'y' | null } | null>(null)
  const [dx, setDx] = useState(0)
  const [gliding, setGliding] = useState(false)
  const turn = (dir: 1 | -1) => {
    const w = ref.current?.getBoundingClientRect().width ?? 300
    setGliding(true)
    setDx(-dir * w * 0.6)
    window.setTimeout(() => {
      const d = new Date(day)
      d.setDate(1)
      d.setMonth(d.getMonth() + dir)
      onPick(d)
    }, 140)
  }
  // a new month (swiped to, or the timeline went into it): slide it in from its side
  const monthKey = format(day, 'yyyy-MM')
  const prevMonth = useRef(day)
  const monthJumped = !isSameMonth(prevMonth.current, day)
  useLayoutEffect(() => {
    const diff = differenceInCalendarMonths(day, prevMonth.current)
    prevMonth.current = day
    if (!diff) return
    const w = ref.current?.getBoundingClientRect().width ?? 300
    setGliding(false)
    setDx(Math.sign(diff) * w * 0.6)
    const raf = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        setGliding(true)
        setDx(0)
        window.setTimeout(() => setGliding(false), 320)
      }),
    )
    return () => cancelAnimationFrame(raf)
  }, [monthKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const { boxes, fresh } = useBoxes(ref, `${monthKey}:${weeks}`)
  const live = shift && shift.days !== 0
  const sel = boxAt(boxes, differenceInCalendarDays(selected, first) + (shift?.days ?? 0))
  const selMode = monthJumped || fresh ? 'jump' : live ? (shift.gliding ? 'glide' : 'follow') : 'spring'
  const w0 = ref.current?.getBoundingClientRect().width ?? 300
  return (
    <div
      ref={ref}
      className={'month-grid' + (dragging ? ' dragging' : '')}
      style={{
        transform: dx ? `translateX(${dx}px)` : undefined,
        opacity: dx ? Math.max(0.15, 1 - Math.abs(dx) / w0) : undefined,
        transition: gliding ? 'transform 0.3s cubic-bezier(0.2, 0.8, 0.3, 1.04), opacity 0.3s ease-out' : 'none',
      }}
      onTouchStart={(e: TouchEvent) => {
        if (dragging || e.touches.length !== 1) return
        sw.current = { x0: e.touches[0].clientX, y0: e.touches[0].clientY, t0: Date.now(), axis: null }
      }}
      onTouchMove={(e: TouchEvent) => {
        const s = sw.current
        if (!s || dragging) return
        const x = e.touches[0].clientX - s.x0
        const y = e.touches[0].clientY - s.y0
        if (!s.axis) {
          if (Math.hypot(x, y) < 8) return
          s.axis = Math.abs(x) > Math.abs(y) ? 'x' : 'y'
        }
        if (s.axis === 'x') setDx(x * 0.85)
      }}
      onTouchEnd={() => {
        const s = sw.current
        sw.current = null
        if (!s || s.axis !== 'x') return
        const w = ref.current?.getBoundingClientRect().width ?? 300
        const speed = Math.abs(dx) / Math.max(1, Date.now() - s.t0)
        if (Math.abs(dx) > w * 0.2 || (speed > 0.4 && Math.abs(dx) > 30)) turn(dx < 0 ? 1 : -1)
        else {
          setGliding(true)
          setDx(0)
          window.setTimeout(() => setGliding(false), 320)
        }
      }}
    >
      <SelBox box={sel} mode={selMode} />
      <FlipEdges show={dragging} />
      <div className="month-title">{format(day, 'MMMM yyyy')}</div>
      {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
        <span key={i} className="month-dow">
          {d}
        </span>
      ))}
      {days.map((d) => {
        const m = minis.get(key(d))
        return (
          <button
            key={key(d)}
            className={'mo-day' + (isSameDay(d, selected) ? ' sel' : range?.includes(key(d)) ? ' in-range' : '') + (isToday(d) ? ' today' : '') + (isSameMonth(d, day) ? '' : ' other') + (dropDay === key(d) ? ' drop' : '')}
            data-day={key(d)}
            onClick={() => onPick(d)}
            aria-label={format(d, 'EEEE MMMM d') + busyLabel(m)}
          >
            <Mini m={m} />
            <span className="mo-num">{format(d, 'd')}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Week ↔ month toggle, icon only. */
export function StripToggle({ mode, onChange }: { mode: StripMode; onChange: (m: StripMode) => void }) {
  const next = mode === 'week' ? 'month' : 'week'
  return (
    <button className="btn strip-toggle" onClick={() => onChange(next)} aria-label={`Show ${next}`} title={`Show ${next}`}>
      {mode === 'week' ? (
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
          <rect x="2" y="3" width="16" height="14" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M2 8h16M7.3 8v9M12.6 8v9M2 12.5h16" stroke="currentColor" strokeWidth="1.3" />
        </svg>
      ) : (
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
          <rect x="2" y="6" width="16" height="8" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M6 6v8M10 6v8M14 6v8" stroke="currentColor" strokeWidth="1.3" />
        </svg>
      )}
    </button>
  )
}
