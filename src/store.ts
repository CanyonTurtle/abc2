import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type {
  CalEvent,
  Entity,
  EntityType,
  FieldValue,
  GoalLog,
  Link,
  Note,
  CalExportState,
  GcalState,
  NotifySettings,
  SavedView,
} from './types'
import { BUILTIN_TYPES, seedData } from './seed'

export const DEFAULT_NOTIFY: NotifySettings = {
  enabled: false,
  defaultEvent: [15],
  defaultTask: [15],
  allDayTime: '09:00',
  digest: true,
  digestTime: '07:30',
  showDetails: true,
  sticky: false,
  snoozeMinutes: 10,
}

export const DEFAULT_CAL_EXPORT: CalExportState = {
  daysAhead: 60,
  includeTasks: true,
  lastAt: null,
  items: {},
}

export const DEFAULT_GCAL: GcalState = {
  clientId: '',
  connected: false,
  calendarId: null,
  email: null,
  lastSync: null,
  synced: {},
}

export const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36)

const now = () => new Date().toISOString()

export interface Data {
  types: EntityType[]
  entities: Entity[]
  notes: Note[]
  events: CalEvent[]
  links: Link[]
  goalLogs: GoalLog[]
  dayNotes: Record<string, string>
  dashboardOrder: string[]
  /** saved filter views */
  views: SavedView[]
  /** chip bar order: 'all' | 'type:<id>' | 'view:<id>' */
  chipOrder: string[]
  hiddenChips: string[]
  notify: NotifySettings
  calExport: CalExportState
  gcal: GcalState
}

interface Actions {
  // types
  upsertType: (t: EntityType) => void
  deleteType: (id: string) => void
  // entities
  createEntity: (typeId: string, title: string, fields?: Record<string, FieldValue>) => Entity
  updateEntity: (id: string, patch: Partial<Omit<Entity, 'id'>>) => void
  setField: (id: string, key: string, value: FieldValue) => void
  deleteEntity: (id: string) => void
  toggleTask: (id: string) => void
  // notes
  addNote: (entityId: string, text: string) => void
  updateNote: (id: string, patch: Partial<Note>) => void
  deleteNote: (id: string) => void
  // links
  link: (a: string, b: string) => void
  unlink: (a: string, b: string) => void
  // events
  upsertEvent: (e: CalEvent) => void
  deleteEvent: (id: string) => void
  // goals
  logGoal: (goalId: string, date: string, value: number, note?: string) => void
  deleteGoalLog: (id: string) => void
  setDashboardOrder: (ids: string[]) => void
  // views & chip bar
  upsertView: (v: SavedView) => void
  deleteView: (id: string) => void
  setChips: (order: string[], hidden: string[]) => void
  // notifications
  setNotify: (patch: Partial<NotifySettings>) => void
  setCalExport: (patch: Partial<CalExportState>) => void
  setGcal: (patch: Partial<GcalState> | ((g: GcalState) => Partial<GcalState>)) => void
  // planner
  setDayNote: (date: string, text: string) => void
  // data
  importData: (d: Data) => void
  resetDemo: () => void
  clearAll: () => void
}

export type Store = Data & Actions

const emptyData = (): Data => ({
  types: BUILTIN_TYPES,
  entities: [],
  notes: [],
  events: [],
  links: [],
  goalLogs: [],
  dayNotes: {},
  dashboardOrder: [],
  views: [],
  chipOrder: [],
  hiddenChips: [],
  notify: DEFAULT_NOTIFY,
  calExport: DEFAULT_CAL_EXPORT,
  gcal: DEFAULT_GCAL,
})

export const useStore = create<Store>()(
  persist(
    (set, get) => ({
      ...seedData(),

      upsertType: (t) =>
        set((s) => ({
          types: s.types.some((x) => x.id === t.id)
            ? s.types.map((x) => (x.id === t.id ? t : x))
            : [...s.types, t],
        })),
      deleteType: (id) =>
        set((s) => {
          const t = s.types.find((x) => x.id === id)
          if (!t || t.builtin) return s
          const doomed = new Set(s.entities.filter((e) => e.typeId === id).map((e) => e.id))
          return purgeEntities(s, doomed, { types: s.types.filter((x) => x.id !== id) })
        }),

      createEntity: (typeId, title, fields = {}) => {
        const e: Entity = {
          id: uid(),
          typeId,
          title,
          fields,
          tags: [],
          createdAt: now(),
          updatedAt: now(),
        }
        set((s) => ({
          entities: [...s.entities, e],
          dashboardOrder:
            typeId === 'goal' ? [...s.dashboardOrder, e.id] : s.dashboardOrder,
        }))
        return e
      },
      updateEntity: (id, patch) =>
        set((s) => ({
          entities: s.entities.map((e) =>
            e.id === id ? { ...e, ...patch, updatedAt: now() } : e,
          ),
        })),
      setField: (id, key, value) =>
        set((s) => ({
          entities: s.entities.map((e) =>
            e.id === id
              ? { ...e, fields: { ...e.fields, [key]: value }, updatedAt: now() }
              : e,
          ),
        })),
      deleteEntity: (id) => set((s) => purgeEntities(s, new Set([id]))),
      toggleTask: (id) => {
        const e = get().entities.find((x) => x.id === id)
        if (!e) return
        const done = !e.fields.done
        get().updateEntity(id, {
          fields: { ...e.fields, done, completedAt: done ? now() : null },
        })
      },

      addNote: (entityId, text) =>
        set((s) => ({
          notes: [...s.notes, { id: uid(), entityId, text, createdAt: now() }],
        })),
      updateNote: (id, patch) =>
        set((s) => ({ notes: s.notes.map((n) => (n.id === id ? { ...n, ...patch } : n)) })),
      deleteNote: (id) => set((s) => ({ notes: s.notes.filter((n) => n.id !== id) })),

      link: (a, b) =>
        set((s) => {
          if (a === b || s.links.some((l) => isPair(l, a, b))) return s
          return { links: [...s.links, { id: uid(), a, b }] }
        }),
      unlink: (a, b) => set((s) => ({ links: s.links.filter((l) => !isPair(l, a, b)) })),

      upsertEvent: (ev) =>
        set((s) => ({
          events: s.events.some((x) => x.id === ev.id)
            ? s.events.map((x) => (x.id === ev.id ? ev : x))
            : [...s.events, ev],
        })),
      deleteEvent: (id) => set((s) => ({ events: s.events.filter((e) => e.id !== id) })),

      logGoal: (goalId, date, value, note) =>
        set((s) => ({ goalLogs: [...s.goalLogs, { id: uid(), goalId, date, value, note }] })),
      deleteGoalLog: (id) => set((s) => ({ goalLogs: s.goalLogs.filter((l) => l.id !== id) })),
      setDashboardOrder: (ids) => set({ dashboardOrder: ids }),

      upsertView: (v) =>
        set((s) => ({
          views: s.views.some((x) => x.id === v.id) ? s.views.map((x) => (x.id === v.id ? v : x)) : [...s.views, v],
          chipOrder: s.chipOrder.includes('view:' + v.id) ? s.chipOrder : insertAfterViews(s.chipOrder, 'view:' + v.id),
        })),
      deleteView: (id) =>
        set((s) => ({
          views: s.views.filter((v) => v.id !== id),
          chipOrder: s.chipOrder.filter((c) => c !== 'view:' + id),
          hiddenChips: s.hiddenChips.filter((c) => c !== 'view:' + id),
        })),
      setChips: (chipOrder, hiddenChips) => set({ chipOrder, hiddenChips }),
      setNotify: (patch) => set((s) => ({ notify: { ...s.notify, ...patch } })),
      setCalExport: (patch) => set((s) => ({ calExport: { ...s.calExport, ...patch } })),
      setGcal: (patch) => set((s) => ({ gcal: { ...s.gcal, ...(typeof patch === 'function' ? patch(s.gcal) : patch) } })),

      setDayNote: (date, text) => set((s) => ({ dayNotes: { ...s.dayNotes, [date]: text } })),

      importData: (d) =>
        set({
          ...emptyData(),
          ...d,
          notify: { ...DEFAULT_NOTIFY, ...(d.notify ?? {}) },
          calExport: { ...DEFAULT_CAL_EXPORT, ...(d.calExport ?? {}) },
          gcal: get().gcal,
        }),
      // keep the Google connection (and what it holds) when replacing data, so the next sync cleans up
      resetDemo: () => set((s) => ({ ...seedData(), gcal: s.gcal })),
      clearAll: () => set((s) => ({ ...emptyData(), gcal: s.gcal })),
    }),
    {
      name: 'casebook-v1',
      version: 1,
      partialize: (s) => ({
        types: s.types,
        entities: s.entities,
        notes: s.notes,
        events: s.events,
        links: s.links,
        goalLogs: s.goalLogs,
        dayNotes: s.dayNotes,
        dashboardOrder: s.dashboardOrder,
        views: s.views,
        chipOrder: s.chipOrder,
        hiddenChips: s.hiddenChips,
        notify: s.notify,
        calExport: s.calExport,
        gcal: s.gcal,
      }),
      // fill in settings added after the user's data was first saved
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<Data>
        return {
          ...current,
          ...p,
          notify: { ...DEFAULT_NOTIFY, ...(p.notify ?? {}) },
          calExport: { ...DEFAULT_CAL_EXPORT, ...(p.calExport ?? {}) },
          gcal: { ...DEFAULT_GCAL, ...(p.gcal ?? {}) },
        }
      },
    },
  ),
)

function isPair(l: Link, a: string, b: string) {
  return (l.a === a && l.b === b) || (l.a === b && l.b === a)
}

function purgeEntities(s: Data, doomed: Set<string>, extra: Partial<Data> = {}): Partial<Data> {
  return {
    ...extra,
    entities: s.entities.filter((e) => !doomed.has(e.id)),
    notes: s.notes.filter((n) => !doomed.has(n.entityId)),
    links: s.links.filter((l) => !doomed.has(l.a) && !doomed.has(l.b)),
    goalLogs: s.goalLogs.filter((g) => !doomed.has(g.goalId)),
    events: s.events.map((e) =>
      e.entityIds.some((id) => doomed.has(id))
        ? { ...e, entityIds: e.entityIds.filter((id) => !doomed.has(id)) }
        : e,
    ),
    dashboardOrder: s.dashboardOrder.filter((id) => !doomed.has(id)),
  }
}

export function exportData(): Data {
  const s = useStore.getState()
  return {
    types: s.types,
    entities: s.entities,
    notes: s.notes,
    events: s.events,
    links: s.links,
    goalLogs: s.goalLogs,
    dayNotes: s.dayNotes,
    dashboardOrder: s.dashboardOrder,
    views: s.views,
    chipOrder: s.chipOrder,
    hiddenChips: s.hiddenChips,
    notify: s.notify,
    calExport: s.calExport,
    gcal: s.gcal,
  }
}

/* ---------- selectors / helpers ---------- */

export function linkedIds(links: Link[], id: string): string[] {
  const out: string[] = []
  for (const l of links) {
    if (l.a === id) out.push(l.b)
    else if (l.b === id) out.push(l.a)
  }
  return out
}

export function typeOf(types: EntityType[], typeId: string): EntityType {
  return (
    types.find((t) => t.id === typeId) ?? {
      id: typeId,
      name: 'Unknown',
      plural: 'Unknown',
      icon: '❔',
      color: '#888',
      fields: [],
    }
  )
}

/** The icon & color to show for a record: its own if set, else its type's. */
export function lookOf(types: EntityType[], e: Pick<Entity, 'typeId' | 'icon' | 'color'>) {
  const t = typeOf(types, e.typeId)
  return { icon: e.icon || t.icon, color: e.color || t.color }
}

/** New views go right after the last view chip (or after "All"). */
function insertAfterViews(order: string[], chip: string) {
  const out = [...order]
  let at = -1
  out.forEach((c, i) => {
    if (c === 'all' || c.startsWith('view:')) at = i
  })
  out.splice(at + 1, 0, chip)
  return out
}

export interface Chip {
  id: string
  kind: 'all' | 'type' | 'view'
  label: string
  icon: string
  color: string
  hidden: boolean
}

/** The chip bar in display order: saved order first, then anything new, flagged if hidden. */
export function chipList(s: Pick<Data, 'types' | 'views' | 'chipOrder' | 'hiddenChips'>): Chip[] {
  const all: Chip[] = [
    { id: 'all', kind: 'all', label: 'All', icon: '✱', color: 'var(--accent)', hidden: false },
    ...s.views.map((v) => ({ id: 'view:' + v.id, kind: 'view' as const, label: v.name, icon: v.icon, color: v.color, hidden: false })),
    ...s.types.map((t) => ({ id: 'type:' + t.id, kind: 'type' as const, label: t.plural, icon: t.icon, color: t.color, hidden: false })),
  ]
  const byId = new Map(all.map((c) => [c.id, c]))
  const ordered = [...s.chipOrder.filter((id) => byId.has(id)), ...all.map((c) => c.id).filter((id) => !s.chipOrder.includes(id))]
  return ordered.map((id) => ({ ...byId.get(id)!, hidden: id !== 'all' && s.hiddenChips.includes(id) }))
}
