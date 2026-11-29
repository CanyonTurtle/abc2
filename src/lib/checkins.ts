import { format } from 'date-fns'
import type { CalEvent, Entity, EventKind, GoalLog, Tombstones } from '../types'

/**
 * Check-ins: quick logs of a habit ("💧 +2 glasses"), kept as events of a check-in kind
 * (`EventKind.checkin`). They're instant (start = end), always count as happened, and stay off the
 * schedule: not on the planner's timeline or week strip, not on Google Calendar, never asked "did it
 * happen?". They show on the goal that counts them, on the Plan tab's tally, and in the kind's
 * history.
 *
 * A goal you log yourself is a goal counting a check-in kind. Before, such goals ("manual") kept
 * their own list of logs (`GoalLog`); `migrateCheckins` gives each one a kind of its own and turns
 * its logs into check-ins. It also runs when a goal is set to "check-ins" (source `manual`), so every
 * way of making one ends the same.
 */

/** The number field a goal's own check-in kind records. */
export const AMOUNT = 'amount'

export const isCheckinKind = (kinds: EventKind[] | undefined, id?: string) => !!id && !!kinds?.find((k) => k.id === id)?.checkin

export const isCheckin = (ev: Pick<CalEvent, 'kind'>, kinds: EventKind[] | undefined) => isCheckinKind(kinds, ev.kind)

/** The kind a goal's check-ins go into (fixed id, so every device makes the same one). */
export const goalKindId = (goalId: string) => `ck-${goalId}`

/** A check-in of `kind`, now (or at noon on `date`). */
export function newCheckin(
  kind: EventKind,
  opts: { id: string; value?: number; field?: string; date?: string; note?: string; space?: string; entityIds?: string[] },
): CalEvent {
  const today = format(new Date(), 'yyyy-MM-dd')
  const at = !opts.date || opts.date === today ? new Date() : new Date(`${opts.date}T12:00:00`)
  const iso = at.toISOString()
  const field = opts.field ?? kind.fields.find((f) => f.type === 'number')?.key
  return {
    id: opts.id,
    title: kind.name,
    start: iso,
    end: iso,
    kind: kind.id,
    entityIds: opts.entityIds ?? [],
    ...(field && opts.value !== undefined ? { fields: { [field]: opts.value } } : {}),
    ...(opts.note ? { description: opts.note } : {}),
    ...(opts.space ? { space: opts.space } : {}),
  }
}

/** A check-in's amount in a goal's measure ("count" counts one each). */
export const checkinValue = (ev: CalEvent, measure: string) => (measure === 'count' ? 1 : Number(ev.fields?.[measure]) || 0)

interface CheckinData {
  entities: Entity[]
  events: CalEvent[]
  eventKinds: EventKind[]
  goalLogs: GoalLog[]
  deleted: Tombstones
}

const isManual = (g: Entity) => g.typeId === 'goal' && (!g.fields.source || g.fields.source === 'manual')

/**
 * Give every goal you log yourself a check-in kind, and turn old goal logs into check-ins. Returns a
 * patch, or null when there's nothing to do. `stamp`: write tombstones and the source records' own
 * times (for data from another device or a backup, which the stamping setter doesn't see); local
 * changes leave both to it.
 */
export function migrateCheckins(s: CheckinData, opts: { stamp?: boolean } = {}): Partial<CheckinData> | null {
  const manual = s.entities.filter(isManual)
  const logGoals = new Set(s.entities.filter((e) => e.typeId === 'goal').map((e) => e.id))
  if (!manual.length && !(s.goalLogs ?? []).some((l) => logGoals.has(l.goalId))) return null
  const stamp = opts.stamp ?? false
  const at = new Date().toISOString()
  const kinds = [...s.eventKinds]
  const byId = new Map(s.entities.map((e) => [e.id, e]))

  for (const g of manual) {
    const kid = goalKindId(g.id)
    const unit = String(g.fields.unit ?? '').trim()
    if (!kinds.some((k) => k.id === kid))
      kinds.push({
        id: kid,
        name: g.title || 'Check-in',
        icon: g.icon || '✔️',
        color: g.color || '#d1702f',
        outcome: 'log',
        checkin: true,
        fields: [{ key: AMOUNT, label: unit ? unit[0].toUpperCase() + unit.slice(1) : 'Amount', type: 'number' }],
        ...(g.batch ? { batch: g.batch } : {}),
        ...(stamp ? { updatedAt: g.updatedAt } : {}),
      })
    byId.set(g.id, { ...g, fields: { ...g.fields, source: 'kind', kindId: kid, measure: AMOUNT } })
  }

  const events = [...s.events]
  const have = new Set(events.map((e) => e.id))
  const deleted: Tombstones = { ...s.deleted }
  // a log whose goal hasn't arrived yet (another space, later in a sync) waits for it
  const waiting: GoalLog[] = []
  for (const l of s.goalLogs ?? []) {
    const goal = byId.get(l.goalId)
    const kid = goal?.fields.kindId ? String(goal.fields.kindId) : goalKindId(l.goalId)
    const kind = kinds.find((k) => k.id === kid)
    const id = `ck-${l.id}`
    if (!kind) {
      waiting.push(l)
      continue
    }
    if (!have.has(id)) {
      const start = new Date(`${l.date}T12:00:00`).toISOString()
      events.push({
        id,
        title: kind.name,
        start,
        end: start,
        kind: kind.id,
        entityIds: [],
        fields: { [kind.fields.find((f) => f.type === 'number')?.key ?? AMOUNT]: l.value },
        ...(l.note ? { description: l.note } : {}),
        ...(l.space ? { space: l.space } : {}),
        ...(l.batch ? { batch: l.batch } : {}),
        ...(stamp ? { updatedAt: l.updatedAt ?? start } : {}),
      })
      have.add(id)
    }
    if (stamp) deleted['goalLogs:' + l.id] = { at, space: l.space ?? 'local' }
  }

  return {
    entities: s.entities.map((e) => byId.get(e.id)!),
    events,
    eventKinds: kinds,
    goalLogs: waiting,
    ...(stamp ? { deleted } : {}),
  }
}
