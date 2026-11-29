import { allOccurrences } from './repeat'
import {
  addDays,
  addMonths,
  addWeeks,
  endOfDay,
  endOfMonth,
  endOfWeek,
  format,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns'
import { happened } from './outcomes'
import { isCheckinKind } from './checkins'
import type { CalEvent, Entity, GoalPeriod, GoalSource, GoalWidget, Link, EventKind } from '../types'
import { linkedIds } from '../store'

export const WEEK_OPTS = { weekStartsOn: 1 as const }

export interface GoalConfig {
  source: GoalSource
  target: number
  unit: string
  period: GoalPeriod
  widget: GoalWidget
  /** source 'kind': which event kind, and 'count' or a numeric field to add up */
  kindId: string
  measure: string
  /** source 'records': which type */
  recordType: string
}

export function goalConfig(g: Entity): GoalConfig {
  return {
    kindId: String(g.fields.kindId ?? ''),
    measure: String(g.fields.measure || 'count'),
    recordType: String(g.fields.recordType || 'person'),
    source: (g.fields.source as GoalSource) || 'manual',
    target: Number(g.fields.target) || 1,
    unit: (g.fields.unit as string) || '',
    period: (g.fields.period as GoalPeriod) || 'week',
    widget: (g.fields.widget as GoalWidget) || 'progress',
  }
}

export function periodRange(period: GoalPeriod, ref: Date): [Date, Date] {
  switch (period) {
    case 'day':
      return [startOfDay(ref), endOfDay(ref)]
    case 'week':
      return [startOfWeek(ref, WEEK_OPTS), endOfWeek(ref, WEEK_OPTS)]
    case 'month':
      return [startOfMonth(ref), endOfMonth(ref)]
    case 'total':
      return [new Date(0), new Date(8640000000000000)]
  }
}

export function shiftPeriod(period: GoalPeriod, ref: Date, n: number): Date {
  switch (period) {
    case 'day':
      return addDays(ref, n)
    case 'month':
      return addMonths(ref, n)
    default:
      return addWeeks(ref, n)
  }
}

export function periodLabel(period: GoalPeriod) {
  return { day: 'today', week: 'this week', month: 'this month', total: 'overall' }[period]
}

interface Ctx {
  links: Link[]
  events: CalEvent[]
  eventKinds?: EventKind[]
  entities: Entity[]
}

/** Entities whose events/tasks count towards this goal: the goal itself plus anything linked to it. */
function relatedSet(goalId: string, links: Link[]) {
  return new Set([goalId, ...linkedIds(links, goalId)])
}

export function valueInRange(g: Entity, ctx: Ctx, from: Date, to: Date): number {
  const cfg = goalConfig(g)
  const inRange = (d: Date) => d >= from && d <= to
  // "manual" goals get a check-in kind of their own (src/lib/checkins.ts), so they count like 'kind'
  if (cfg.source === 'manual') return 0
  if (cfg.source === 'kind') {
    let sum = 0
    for (const e of allOccurrences(ctx.events)) {
      if (e.kind !== cfg.kindId || !inRange(new Date(e.start)) || !happened(e, ctx.eventKinds ?? [])) continue
      sum += cfg.measure === 'count' ? 1 : Number(e.fields?.[cfg.measure]) || 0
    }
    return sum
  }
  if (cfg.source === 'records') {
    // things you added yourself (imports and demo data don't count as "new")
    return ctx.entities.filter((e) => e.typeId === cfg.recordType && !e.batch && inRange(new Date(e.createdAt))).length
  }
  if (cfg.source === 'events') {
    const rel = relatedSet(g.id, ctx.links)
    return allOccurrences(ctx.events).filter(
      (e) => e.entityIds.some((id) => rel.has(id)) && inRange(new Date(e.start)) && happened(e, ctx.eventKinds ?? []),
    ).length
  }
  // tasks
  const linked = new Set(linkedIds(ctx.links, g.id))
  return ctx.entities.filter(
    (e) =>
      e.typeId === 'task' &&
      linked.has(e.id) &&
      e.fields.done &&
      inRange(e.fields.completedAt ? new Date(String(e.fields.completedAt)) : new Date()),
  ).length
}

export interface PeriodPoint {
  label: string
  value: number
  met: boolean
  current: boolean
}

export interface GoalStats {
  cfg: GoalConfig
  current: number
  pct: number
  streak: number
  history: PeriodPoint[]
  /** for task-based goals: linked tasks total */
  linkedTaskCount?: number
  /** event-based goals: what's planned for the rest of the period (not yet happened) */
  scheduled: number
}

/** Events still ahead this period that would count toward the goal once they happen. */
export function scheduledInRange(g: Entity, ctx: Ctx, to: Date, now = new Date()): number {
  const cfg = goalConfig(g)
  if (cfg.source !== 'events' && cfg.source !== 'kind') return 0
  const rel = cfg.source === 'events' ? relatedSet(g.id, ctx.links) : null
  let n = 0
  for (const e of allOccurrences(ctx.events)) {
    const t = new Date(e.start)
    if (t <= now || t > to || e.outcome) continue
    if (rel ? !e.entityIds.some((id) => rel.has(id)) : e.kind !== cfg.kindId) continue
    n += cfg.source === 'kind' && cfg.measure !== 'count' ? Number(e.fields?.[cfg.measure]) || 0 : 1
  }
  return n
}

export function goalStats(g: Entity, ctx: Ctx, today = new Date(), n = 0): GoalStats {
  const cfg = goalConfig(g)
  const [from, to] = periodRange(cfg.period, today)
  const current = valueInRange(g, ctx, from, to)
  const histPeriod: GoalPeriod = cfg.period === 'total' ? 'week' : cfg.period
  const count = n || (histPeriod === 'day' ? 14 : histPeriod === 'week' ? 8 : 6)

  const history: PeriodPoint[] = []
  for (let i = count - 1; i >= 0; i--) {
    const ref = shiftPeriod(histPeriod, today, -i)
    const [f, t] = periodRange(histPeriod, ref)
    const value = valueInRange(g, ctx, f, t)
    history.push({
      label:
        histPeriod === 'day' ? format(ref, 'EEEEE') : histPeriod === 'week' ? format(f, 'M/d') : format(ref, 'MMM'),
      value,
      met: cfg.period !== 'total' && value >= cfg.target,
      current: i === 0,
    })
  }

  // streak of consecutive met periods (current period counts if met; otherwise starts from previous)
  let streak = 0
  if (cfg.period !== 'total') {
    let i = 0
    const [cf, ct] = periodRange(cfg.period, today)
    if (valueInRange(g, ctx, cf, ct) >= cfg.target) streak = 1
    i = 1
    for (; i < 400; i++) {
      const [f, t] = periodRange(cfg.period, shiftPeriod(cfg.period, today, -i))
      // check-ins can be logged for days before the goal existed; events only count from then on
      if (t < new Date(g.createdAt) && !isCheckinKind(ctx.eventKinds, cfg.kindId)) break
      if (valueInRange(g, ctx, f, t) >= cfg.target) streak++
      else break
    }
  }

  const linkedTaskCount =
    cfg.source === 'tasks'
      ? ctx.entities.filter((e) => e.typeId === 'task' && linkedIds(ctx.links, g.id).includes(e.id)).length
      : undefined

  return {
    cfg,
    current,
    pct: Math.min(1, current / cfg.target),
    streak,
    history,
    linkedTaskCount,
    scheduled: scheduledInRange(g, ctx, to),
  }
}
