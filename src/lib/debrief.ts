import { create } from 'zustand'
import type { Data } from '../store'
import type { EventKind, EntityType } from '../types'

/**
 * What changed because of another device or person: counted when a sync brings records in (a space's
 * Drive file merged, or edits made in Google Calendar), never for your own edits. Returning to the
 * app (it opens, or comes back from the background) shows the summary in a popup ("While you were
 * away"); while you're using it, a toast says it quietly.
 */

/** Added / changed / removed per kind of thing, plus tasks completed. */
export interface Counts {
  tasksAdded: number
  tasksCompleted: number
  tasksChanged: number
  tasksRemoved: number
  eventsAdded: number
  eventsChanged: number
  eventsRemoved: number
  checkins: number
  /** other record types (people, projects, notes, goals, your own types): typeId → counts */
  records: Record<string, { added: number; changed: number; removed: number }>
  /** where it came from (space names) */
  from: string[]
}

export const emptyCounts = (): Counts => ({
  tasksAdded: 0,
  tasksCompleted: 0,
  tasksChanged: 0,
  tasksRemoved: 0,
  eventsAdded: 0,
  eventsChanged: 0,
  eventsRemoved: 0,
  checkins: 0,
  records: {},
  from: [],
})

type Snap = Pick<Data, 'entities' | 'events' | 'eventKinds'>

/** What changed from `before` to `after` (records compared by id and updatedAt). */
export function diffData(before: Snap, after: Snap): Counts {
  const c = emptyCounts()
  const checkinKinds = new Set((after.eventKinds ?? []).filter((k: EventKind) => k.checkin).map((k) => k.id))
  const prevE = new Map(before.entities.map((e) => [e.id, e]))
  const nextE = new Map(after.entities.map((e) => [e.id, e]))
  const bump = (typeId: string, k: 'added' | 'changed' | 'removed') => {
    const r = (c.records[typeId] ??= { added: 0, changed: 0, removed: 0 })
    r[k]++
  }
  for (const e of after.entities) {
    const p = prevE.get(e.id)
    if (p && p.updatedAt === e.updatedAt) continue
    if (e.typeId === 'task') {
      if (!p) c.tasksAdded++
      else if (e.fields.done && !p.fields.done) c.tasksCompleted++
      else c.tasksChanged++
      // a repeating task ticked off elsewhere also brings its next one: that's not news
      continue
    }
    bump(e.typeId, p ? 'changed' : 'added')
  }
  for (const p of before.entities) {
    if (nextE.has(p.id)) continue
    if (p.typeId === 'task') c.tasksRemoved++
    else bump(p.typeId, 'removed')
  }
  const prevV = new Map(before.events.map((e) => [e.id, e]))
  const nextV = new Map(after.events.map((e) => [e.id, e]))
  for (const e of after.events) {
    const p = prevV.get(e.id)
    if (p && p.updatedAt === e.updatedAt) continue
    if (e.kind && checkinKinds.has(e.kind)) {
      if (!p) c.checkins++
      continue
    }
    if (!p) c.eventsAdded++
    else c.eventsChanged++
  }
  for (const p of before.events) if (!nextV.has(p.id) && !(p.kind && checkinKinds.has(p.kind))) c.eventsRemoved++
  return c
}

export function addCounts(a: Counts, b: Counts): Counts {
  const records = { ...a.records }
  for (const [t, r] of Object.entries(b.records)) {
    const x = records[t] ?? { added: 0, changed: 0, removed: 0 }
    records[t] = { added: x.added + r.added, changed: x.changed + r.changed, removed: x.removed + r.removed }
  }
  return {
    tasksAdded: a.tasksAdded + b.tasksAdded,
    tasksCompleted: a.tasksCompleted + b.tasksCompleted,
    tasksChanged: a.tasksChanged + b.tasksChanged,
    tasksRemoved: a.tasksRemoved + b.tasksRemoved,
    eventsAdded: a.eventsAdded + b.eventsAdded,
    eventsChanged: a.eventsChanged + b.eventsChanged,
    eventsRemoved: a.eventsRemoved + b.eventsRemoved,
    checkins: a.checkins + b.checkins,
    records,
    from: [...new Set([...a.from, ...b.from])],
  }
}

export const isEmpty = (c: Counts) =>
  !c.tasksAdded &&
  !c.tasksCompleted &&
  !c.tasksChanged &&
  !c.tasksRemoved &&
  !c.eventsAdded &&
  !c.eventsChanged &&
  !c.eventsRemoved &&
  !c.checkins &&
  Object.values(c.records).every((r) => !r.added && !r.changed && !r.removed)

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

/** The summary as lines, most interesting first: [icon, text]. */
export function summaryLines(c: Counts, types: EntityType[]): [string, string][] {
  const out: [string, string][] = []
  const parts = (bits: [number, string][]) => bits.filter(([n]) => n).map(([n, w]) => `${n} ${w}`).join(' · ')
  if (c.tasksCompleted) out.push(['✅', `${plural(c.tasksCompleted, 'task')} completed`])
  if (c.tasksAdded) out.push(['📋', `${plural(c.tasksAdded, 'task')} added`])
  const tOther = parts([
    [c.tasksChanged, 'changed'],
    [c.tasksRemoved, 'removed'],
  ])
  if (tOther) out.push(['📋', `Tasks: ${tOther}`])
  const ev = parts([
    [c.eventsAdded, 'added'],
    [c.eventsChanged, 'changed'],
    [c.eventsRemoved, 'removed'],
  ])
  if (ev) out.push(['🗓', `Events: ${ev}`])
  // new projects first, then everything else by type
  const order = Object.keys(c.records).sort((a, b) => Number(b === 'project') - Number(a === 'project'))
  for (const t of order) {
    const r = c.records[t]
    const ty = types.find((x) => x.id === t)
    const name = (n: number) => (n === 1 ? (ty?.name ?? 'record') : (ty?.plural ?? 'records')).toLowerCase()
    if (r.added) out.push([ty?.icon ?? '•', `${r.added} new ${name(r.added)}`])
    const rest = parts([
      [r.changed, 'changed'],
      [r.removed, 'removed'],
    ])
    if (rest) out.push([ty?.icon ?? '•', `${ty?.plural ?? 'Records'}: ${rest}`])
  }
  if (c.checkins) out.push(['✔️', `${plural(c.checkins, 'check-in')} logged`])
  return out
}

/** One line for the toast. */
export function summaryText(c: Counts, types: EntityType[]): string {
  return summaryLines(c, types)
    .map(([, t]) => t)
    .join(', ')
}

/* ---------- when to say it ---------- */

/**
 * "Away": the app has just opened, or came back from the background. The first sync that brings
 * changes after that is told in the popup; changes while you're here, in a toast.
 */
let away = true
if (typeof document !== 'undefined')
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') away = true
  })

let pending = emptyCounts()

interface DebriefState {
  shown: { counts: Counts; mode: 'modal' | 'toast'; at: number } | null
  dismiss: () => void
}
export const useDebrief = create<DebriefState>((set) => ({
  shown: null,
  dismiss: () => set({ shown: null }),
}))

/** Count what a sync step brought in (from the space named `from`). */
export function noteRemote(before: Snap, after: Snap, from: string) {
  const c = diffData(before, after)
  if (isEmpty(c)) return
  pending = addCounts(pending, { ...c, from: [from] })
}

/** A sync run finished: say what it brought, if anything. */
export function syncFinished() {
  const c = pending
  pending = emptyCounts()
  const wasAway = away
  away = false
  if (isEmpty(c)) return
  const cur = useDebrief.getState().shown
  // a popup still open gathers what comes next; a toast is replaced
  if (cur?.mode === 'modal') useDebrief.setState({ shown: { ...cur, counts: addCounts(cur.counts, c) } })
  else useDebrief.setState({ shown: { counts: c, mode: wasAway ? 'modal' : 'toast', at: Date.now() } })
}

/** For the phone checks: count a change as if a sync brought it, then finish the sync. */
export function simulateRemote(before: Snap, after: Snap, from: string, opts: { away?: boolean } = {}) {
  if (opts.away !== undefined) away = opts.away
  noteRemote(before, after, from)
  syncFinished()
}

