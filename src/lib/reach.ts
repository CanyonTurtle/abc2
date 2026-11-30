import { addMinutes } from 'date-fns'
import { create } from 'zustand'
import { spaceOf, uid, useStore } from '../store'
import type { CalEvent, EventKind } from '../types'

/**
 * Reaching out from a person's page: tapping Call, Text or Email notes who and how before the phone
 * takes over; coming back to Casebook asks whether you reached them, and a yes logs a short "Reach out"
 * event with them, so it counts as keeping in touch (their timeline, "last contact", goals).
 */
export type Channel = 'call' | 'text' | 'email'

export interface Pending {
  entityId: string
  channel: Channel
  /** when the button was tapped (ms) */
  at: number
}

/** The kind reach-outs are logged as (a fixed id, so every device has the same one). */
export const REACH_KIND: EventKind = {
  id: 'kind-reachout',
  name: 'Reach out',
  icon: '💬',
  color: '#4a8fa8',
  outcome: 'log',
  fields: [{ key: 'channel', label: 'How', type: 'select', options: ['Call', 'Text', 'Email', 'Message left'] }],
}

const KEY = 'casebook-reach'
/** Asked about only this long after the tap. */
const FRESH_MS = 2 * 60 * 60 * 1000

const read = (): Pending | null => {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Pending | null
    return p && Date.now() - p.at < FRESH_MS ? p : null
  } catch {
    return null
  }
}
const clear = () => {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}

interface ReachState {
  asking: Pending | null
  close: () => void
}
export const useReach = create<ReachState>((set) => ({
  asking: null,
  close: () => {
    clear()
    set({ asking: null })
  },
}))

/** We left the app (the phone or mail app opened) since the tap. */
let left = false

/** A Call / Text / Email button was tapped. */
export function startReach(entityId: string, channel: Channel) {
  left = false
  try {
    localStorage.setItem(KEY, JSON.stringify({ entityId, channel, at: Date.now() } satisfies Pending))
  } catch {
    /* private mode: no question afterwards */
  }
}

/** Back in Casebook: ask, if a tap is waiting for an answer. */
function check() {
  const p = read()
  if (!p) return
  if (!useStore.getState().entities.some((e) => e.id === p.entityId)) return clear()
  useReach.setState({ asking: p })
}

let started = false
export function initReach() {
  if (started || typeof document === 'undefined') return
  started = true
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') left = true
    else if (left) check()
  })
  window.addEventListener('blur', () => (left = true))
  window.addEventListener('focus', () => left && check())
  // the phone closed Casebook while you were in the call: ask when it opens again
  if (read()) setTimeout(check, 600)
}

/** Log the reach-out: "📞 Called Sam" with them, from the tap until you came back (a call), or a few minutes. */
export function logReach(p: Pending, how: 'talked' | 'message' | 'sent', note?: string) {
  const s = useStore.getState()
  const person = s.entities.find((e) => e.id === p.entityId)
  if (!person) return
  if (!s.eventKinds.some((k) => k.id === REACH_KIND.id)) s.upsertKind(REACH_KIND)
  const name = person.title.split(' ')[0] || person.title
  const start = new Date(p.at)
  const away = Math.round((Date.now() - p.at) / 60000)
  const minutes = p.channel === 'call' && how === 'talked' ? Math.max(5, Math.min(60, away)) : 5
  const [title, channel] =
    how === 'message'
      ? [`📞 Left ${name} a message`, 'Message left']
      : p.channel === 'call'
        ? [`📞 Called ${name}`, 'Call']
        : p.channel === 'text'
          ? [`💬 Texted ${name}`, 'Text']
          : [`✉️ Emailed ${name}`, 'Email']
  const ev: CalEvent = {
    id: uid(),
    title,
    start: start.toISOString(),
    end: addMinutes(start, minutes).toISOString(),
    entityIds: [person.id],
    kind: REACH_KIND.id,
    fields: { channel },
    space: spaceOf(person),
    ...(note?.trim() ? { description: note.trim() } : {}),
  }
  s.upsertEvent(ev)
}
