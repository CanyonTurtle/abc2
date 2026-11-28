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
import type { CalEvent, Entity, GoalLog, GoalPeriod, GoalSource, GoalWidget, Link, EventKind } from '../types'
import { linkedIds } from '../store'

export const WEEK_OPTS = { weekStartsOn: 1 as const }

export interface GoalConfig {
  source: GoalSource
  target: number
  unit: string
  period: GoalPeriod
  widget: GoalWidget
}

export function goalConfig(g: Entity): GoalConfig {
  return {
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
  goalLogs: GoalLog[]
}

/** Entities whose events/tasks count towards this goal: the goal itself plus anything linked to it. */
function relatedSet(goalId: string, links: Link[]) {
  return new Set([goalId, ...linkedIds(links, goalId)])
}

export function valueInRange(g: Entity, ctx: Ctx, from: Date, to: Date): number {
  const cfg = goalConfig(g)
  const inRange = (d: Date) => d >= from && d <= to
  if (cfg.source === 'manual') {
    let sum = 0
    for (const l of ctx.goalLogs) {
      if (l.goalId !== g.id) continue
      if (inRange(new Date(l.date + 'T12:00:00'))) sum += l.value
    }
    return sum
  }
  if (cfg.source === 'events') {
    const rel = relatedSet(g.id, ctx.links)
    return ctx.events.filter(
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
      if (t < new Date(g.createdAt) && cfg.source !== 'manual') break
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
  }
}
