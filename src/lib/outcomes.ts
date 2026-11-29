import type { CalEvent, EventKind } from '../types'

/**
 * Where an event stands:
 * - upcoming: hasn't started (or is under way);
 * - awaiting: over, but its kind needs you to say whether it happened;
 * - happened / cancelled / missed: recorded (or, for kinds that don't need it, happened once past).
 */
export type EventStatus = 'upcoming' | 'awaiting' | 'happened' | 'cancelled' | 'missed'

export const kindOf = (kinds: EventKind[], id?: string) => (id ? kinds.find((k) => k.id === id) : undefined)

export function eventStatus(ev: CalEvent, kinds: EventKind[], now = Date.now()): EventStatus {
  if (ev.outcome) return ev.outcome
  const kind = kindOf(kinds, ev.kind)
  // a check-in is a record of something done
  if (kind?.checkin) return 'happened'
  const mode = kind?.outcome ?? 'auto'
  if (mode === 'required') return Date.parse(ev.end) <= now ? 'awaiting' : 'upcoming'
  return Date.parse(ev.start) <= now ? 'happened' : 'upcoming'
}

/** Did it (or will it, if still planned) count: happened, or not called off. */
export const happened = (ev: CalEvent, kinds: EventKind[], now = Date.now()) => eventStatus(ev, kinds, now) === 'happened'

export const OUTCOME_LABEL: Record<EventStatus, string> = {
  upcoming: 'Planned',
  awaiting: 'Did it happen?',
  happened: 'Happened',
  cancelled: 'Cancelled',
  missed: 'Missed',
}
export const OUTCOME_MARK: Partial<Record<EventStatus, string>> = { happened: '✅', cancelled: '✕', missed: '✕', awaiting: '?' }

/** One-line summary of what happened with someone, e.g. "6 happened · 2 cancelled". */
export function outcomeSummary(events: CalEvent[], kinds: EventKind[], now = Date.now()): string {
  const n = { happened: 0, cancelled: 0, missed: 0 }
  for (const e of events) {
    const st = eventStatus(e, kinds, now)
    if (st === 'happened' || st === 'cancelled' || st === 'missed') n[st]++
  }
  return [n.happened && `${n.happened} happened`, n.cancelled && `${n.cancelled} cancelled`, n.missed && `${n.missed} missed`]
    .filter(Boolean)
    .join(' · ')
}
