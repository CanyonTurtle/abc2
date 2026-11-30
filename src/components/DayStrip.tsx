import { taskPreviews } from '../lib/repeat'
import { addDays, endOfMonth, format, isSameDay, isSameMonth, isToday, startOfMonth, startOfWeek } from 'date-fns'
import { useMemo, useRef, useState, type CSSProperties, type TouchEvent } from 'react'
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

export function WeekStrip({ day, onPick, dragging, dropDay, anchor, range }: { day: Date; onPick: (d: Date) => void } & DropProps) {
  const start = startOfWeek(anchor ?? day, WEEK_OPTS)
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(start, i)), [start.getTime()]) // eslint-disable-line react-hooks/exhaustive-deps
  const minis = useMinis(days)
  return (
    <div className={'week-strip' + (dragging ? ' dragging' : '')}>
      <FlipEdges show={dragging} />
      {days.map((d) => {
        const m = minis.get(key(d))
        return (
          <button
            key={key(d)}
            className={'wk-day' + (isSameDay(d, day) ? ' sel' : range?.includes(key(d)) ? ' in-range' : '') + (isToday(d) ? ' today' : '') + (dropDay === key(d) ? ' drop' : '')}
            data-day={key(d)}
            onClick={() => onPick(d)}
            aria-label={format(d, 'EEEE MMMM d') + busyLabel(m)}
          >
            <Mini m={m} />
            <span className="wk-dow">{format(d, 'EEE')}</span>
            <span className="wk-num">{format(d, 'd')}</span>
          </button>
        )
      })}
    </div>
  )
}

/** The whole month (Monday-first weeks); swipe sideways to change month. */
export function MonthGrid({ day: selected, onPick, dragging, dropDay, anchor, range }: { day: Date; onPick: (d: Date) => void } & DropProps) {
  // the month shown: the selected day's, or the one turned to during a drag
  const day = anchor ?? selected
  const first = startOfWeek(startOfMonth(day), WEEK_OPTS)
  const last = endOfMonth(day)
  const weeks = Math.ceil((last.getTime() - first.getTime() + 864e5) / (7 * 864e5))
  const days = useMemo(() => Array.from({ length: weeks * 7 }, (_, i) => addDays(first, i)), [first.getTime(), weeks]) // eslint-disable-line react-hooks/exhaustive-deps
  const minis = useMinis(days)
  const touch = useRef<{ x: number; y: number } | null>(null)
  const [anim, setAnim] = useState('')
  const shift = (dir: 1 | -1) => {
    const d = new Date(day)
    d.setDate(1)
    d.setMonth(d.getMonth() + dir)
    setAnim(dir > 0 ? 'from-right' : 'from-left')
    onPick(d)
  }
  return (
    <div
      className={'month-grid ' + anim + (dragging ? ' dragging' : '')}
      onAnimationEnd={() => setAnim('')}
      onTouchStart={(e: TouchEvent) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
      onTouchEnd={(e: TouchEvent) => {
        if (!touch.current) return
        const dx = e.changedTouches[0].clientX - touch.current.x
        const dy = e.changedTouches[0].clientY - touch.current.y
        touch.current = null
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) shift(dx < 0 ? 1 : -1)
      }}
    >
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
