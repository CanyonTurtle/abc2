import { addDays, format, parseISO, startOfDay } from 'date-fns'
import { create } from 'zustand'
import { useMemo } from 'react'
import { normalizeAppearance, type Appearance } from './lib/theme'
import { allOccurrences, countBefore, dateKey, nextOccurrence, occurrenceId, shiftRule, splitOccurrenceId } from './lib/repeat'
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
  DayNote,
  ImportBatch,
  EventKind,
  Tag,
  Repeat,
  PlanSession,
  Routine,
  Space,
  Tombstones,
} from './types'
import { EVENTS, EVENTS_LOOK } from './lib/eventsType'
import { BUILTIN_TYPES, DEMO, STARTER_KINDS, demoData } from './seed'
import { migrateChoicesToTags, normalizeEntity, normalizeType, normalizeTypes } from './lib/fields'
import { NOTE, isNote, migrateNotes } from './lib/notes'
import { goalKindId, migrateCheckins, newCheckin } from './lib/checkins'

export const DEFAULT_PLANNER_HOURS = { start: 6, end: 22 }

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

export const LOCAL_SPACE: Space = {
  id: 'local',
  name: 'This device',
  icon: '📱',
  color: '#6b6b6b',
  kind: 'local',
  drive: false,
  calendar: false,
}

export const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36)

const now = () => new Date().toISOString()

let applyingRemote = false
/** True while sync is applying data from another device (listeners can ignore those changes). */
export const isApplyingRemote = () => applyingRemote

export interface Data {
  types: EntityType[]
  /** kinds of event (Workout, Time together…), shared by every space */
  eventKinds: EventKind[]
  /** tags for Tags fields, shared by every space */
  tags: Tag[]
  /** planning routines and their sessions */
  routines: Routine[]
  sessions: PlanSession[]
  entities: Entity[]
  notes: Note[]
  events: CalEvent[]
  links: Link[]
  goalLogs: GoalLog[]
  dayNotes: Record<string, DayNote>
  dashboardOrder: string[]
  /** saved filter views */
  views: SavedView[]
  /** chip bar order: 'all' | 'type:<id>' | 'view:<id>' */
  chipOrder: string[]
  hiddenChips: string[]
  notify: NotifySettings
  calExport: CalExportState
  gcal: GcalState
  /** storage sources: this device + signed-in Google accounts (device-local, not synced) */
  spaces: Space[]
  /** where new records go */
  defaultSpace: string
  /** deletions/moves waiting to reach other devices */
  deleted: Tombstones
  /** imports run on this device (undo list); not synced */
  imports: ImportBatch[]
  /** hours the planner timeline shows by default (it stretches to fit anything outside them) */
  plannerHours?: { start: number; end: number }
  /** theme, light/dark, bezel style and density (this device only) */
  appearance?: Appearance
}

interface Actions {
  // types
  upsertType: (t: EntityType) => void
  deleteType: (id: string) => void
  // entities
  createEntity: (typeId: string, title: string, fields?: Record<string, FieldValue>, opts?: { space?: string }) => Entity
  updateEntity: (id: string, patch: Partial<Omit<Entity, 'id'>>) => void
  setField: (id: string, key: string, value: FieldValue) => void
  deleteEntity: (id: string) => void
  /** apply many record edits at once (bulk actions) */
  updateEntities: (patches: Record<string, Partial<Omit<Entity, 'id'>>>) => void
  deleteEntities: (ids: string[]) => void
  upsertTag: (t: Tag) => void
  /** delete a tag; records that carry it simply stop showing it */
  deleteTag: (id: string) => void
  toggleTask: (id: string) => void
  // notes (records of the Note type; edit and delete them like any record)
  /** a new note at `at` (default now), linked to `links` */
  addNote: (text: string, opts?: { at?: string; links?: string[]; space?: string; pinned?: boolean; tags?: string[] }) => Entity
  // links
  link: (a: string, b: string, space?: string) => void
  unlink: (a: string, b: string) => void
  // events
  /** save an event; saving an occurrence of a series stores just that occurrence (an exception) */
  upsertEvent: (e: CalEvent) => void
  /** delete an event; for an occurrence of a series, just that occurrence; for a series, all of it */
  deleteEvent: (id: string) => void
  /** save changes to an occurrence of a series, for just it or for it and every later one */
  changeOccurrence: (occ: CalEvent, next: CalEvent, scope: 'this' | 'future') => void
  /** delete an occurrence, it and every later one, or the whole series */
  deleteOccurrence: (occ: CalEvent, scope: 'this' | 'future' | 'all') => void
  // goals
  /** log a check-in of a check-in kind: now, or at noon on `date` (yyyy-MM-dd) */
  checkIn: (kindId: string, opts?: { value?: number; field?: string; date?: string; note?: string; space?: string }) => void
  setDashboardOrder: (ids: string[]) => void
  // views & chip bar
  upsertView: (v: SavedView) => void
  deleteView: (id: string) => void
  setChips: (order: string[], hidden: string[]) => void
  // notifications
  setNotify: (patch: Partial<NotifySettings>) => void
  setCalExport: (patch: Partial<CalExportState>) => void
  setGcal: (patch: Partial<GcalState> | ((g: GcalState) => Partial<GcalState>)) => void
  // spaces
  upsertSpace: (sp: Space) => void
  patchSpace: (id: string, patch: Partial<Space> | ((sp: Space) => Partial<Space>)) => void
  /** give a space the identity another device already uses for the same account */
  rekeySpace: (from: string, to: string) => void
  /** forget a space on this device; its records are removed here (they stay in that account) or kept on this device */
  removeSpace: (id: string, keepRecords: boolean) => void
  setDefaultSpace: (id: string) => void
  /** put every record that is only on this device into a space */
  adoptLocalRecords: (spaceId: string) => void
  /** apply data received from sync without stamping it as a local change */
  applyRemote: (patch: Partial<Data>) => void
  // data
  importData: (d: Data) => void
  upsertRoutine: (r: Routine) => void
  deleteRoutine: (id: string) => void
  upsertSession: (s: PlanSession) => void
  upsertKind: (k: EventKind) => void
  /** delete a kind; its events keep their details but lose the kind */
  deleteKind: (id: string) => void
  setPlannerHours: (h: { start: number; end: number }) => void
  setAppearance: (patch: Partial<Appearance>) => void
  /** add the demo records (tagged, kept on this device) or remove every demo record */
  setDemo: (on: boolean) => void
  /** remove every record an import (or the demo data) added */
  removeBatch: (id: string) => void
  /** add/update records from an import as one batch */
  applyImport: (batch: ImportBatch, add: Entity[], update: Entity[], notes: Entity[], links: Link[]) => void
  clearAll: () => void
}

export type Store = Data & Actions

const emptyData = (): Data => ({
  types: BUILTIN_TYPES,
  eventKinds: STARTER_KINDS,
  tags: [],
  routines: [],
  sessions: [],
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
  spaces: [LOCAL_SPACE],
  defaultSpace: 'local',
  deleted: {},
  imports: [],
})

export const useStore = create<Store>()(
  persist(
    (rawSet, get) => {
      // Every local change goes through here: records that changed get a fresh updatedAt and a space,
      // removed records leave a tombstone, and records moved between spaces leave one in the old space.
      const set: typeof rawSet = ((partial: Parameters<typeof rawSet>[0]) => {
        const prev = get()
        rawSet(partial)
        // a goal set to "check-ins" gets its kind (stamped below like any other change)
        const checkins = migrateCheckins(get())
        if (checkins) rawSet(checkins)
        const patch = stampChanges(prev, get())
        if (patch) rawSet(patch)
      }) as typeof rawSet
      return {
      ...emptyData(),

      upsertType: (t) =>
        set((s) => ({
          types: s.types.some((x) => x.id === t.id)
            ? s.types.map((x) => (x.id === t.id ? normalizeType(t) : x))
            : [...s.types, normalizeType(t)],
        })),
      upsertRoutine: (r) =>
        set((s) => ({ routines: s.routines.some((x) => x.id === r.id) ? s.routines.map((x) => (x.id === r.id ? r : x)) : [...s.routines, r] })),
      deleteRoutine: (id) =>
        set((s) => ({ routines: s.routines.filter((x) => x.id !== id), sessions: s.sessions.filter((x) => x.routineId !== id) })),
      upsertSession: (ps) =>
        set((s) => ({ sessions: s.sessions.some((x) => x.id === ps.id) ? s.sessions.map((x) => (x.id === ps.id ? ps : x)) : [...s.sessions, ps] })),
      setPlannerHours: (h) => rawSet({ plannerHours: h }),
      setAppearance: (patch) => rawSet((s) => ({ appearance: normalizeAppearance({ ...s.appearance, ...patch }) })),
      upsertKind: (k) =>
        set((s) => ({
          eventKinds: s.eventKinds.some((x) => x.id === k.id) ? s.eventKinds.map((x) => (x.id === k.id ? k : x)) : [...s.eventKinds, k],
        })),
      deleteKind: (id) =>
        set((s) => ({
          eventKinds: s.eventKinds.filter((x) => x.id !== id),
          events: s.events.map((e) => (e.kind === id ? { ...e, kind: undefined } : e)),
        })),
      deleteType: (id) =>
        set((s) => {
          const t = s.types.find((x) => x.id === id)
          if (!t || t.builtin) return s
          const doomed = new Set(s.entities.filter((e) => e.typeId === id).map((e) => e.id))
          return purgeEntities(s, doomed, { types: s.types.filter((x) => x.id !== id) })
        }),

      createEntity: (typeId, title, fields = {}, opts = {}) => {
        const e: Entity = withDue({
          id: uid(),
          typeId,
          title,
          fields,
          tags: [],
          createdAt: now(),
          updatedAt: now(),
          ...(opts.space ? { space: opts.space } : {}),
        })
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
            e.id === id ? withDue({ ...e, ...patch, updatedAt: now() }) : e,
          ),
        })),
      setField: (id, key, value) =>
        set((s) => ({
          entities: s.entities.map((e) =>
            e.id === id
              ? withDue({ ...e, fields: { ...e.fields, [key]: value }, updatedAt: now() })
              : e,
          ),
        })),
      deleteEntity: (id) => set((s) => purgeEntities(s, new Set([id]))),
      updateEntities: (patches) =>
        set((s) => ({
          entities: s.entities.map((e) => (patches[e.id] ? withDue({ ...e, ...patches[e.id], updatedAt: now() }) : e)),
        })),
      deleteEntities: (ids) => set((s) => purgeEntities(s, new Set(ids))),
      upsertTag: (t) => set((s) => ({ tags: s.tags.some((x) => x.id === t.id) ? s.tags.map((x) => (x.id === t.id ? t : x)) : [...s.tags, t] })),
      deleteTag: (id) => set((s) => ({ tags: s.tags.filter((x) => x.id !== id) })),
      toggleTask: (id) => {
        const e = get().entities.find((x) => x.id === id)
        if (!e) return
        const done = !e.fields.done
        // a repeating task, ticked off for the first time: the next one takes over the rule
        const next = done && e.repeat && !e.repeatedTo ? nextRepeatTask(e) : null
        set((s) => ({
          entities: [
            ...s.entities.map((x) =>
              x.id === id
                ? { ...x, fields: { ...x.fields, done, completedAt: done ? now() : null }, updatedAt: now(), ...(next ? { repeat: undefined, repeatedTo: next.id } : {}) }
                : x,
            ),
            ...(next ? [next] : []),
          ],
          // the next one is linked to the same records
          links: next
            ? [...s.links, ...linkedIds(s.links, id).map((other) => ({ id: uid(), a: next.id, b: other, ...(e.space ? { space: e.space } : {}) }))]
            : s.links,
        }))
      },

      addNote: (text, opts = {}) => {
        const ts = now()
        const e: Entity = {
          id: uid(),
          typeId: NOTE,
          title: text,
          fields: { at: opts.at ?? ts, pinned: !!opts.pinned, ...(opts.tags?.length ? { tags: opts.tags } : {}) },
          tags: [],
          createdAt: ts,
          updatedAt: ts,
          ...(opts.space ? { space: opts.space } : {}),
        }
        set((s) => ({
          entities: [...s.entities, e],
          links: [...s.links, ...(opts.links ?? []).filter((b) => b !== e.id).map((b) => ({ id: uid(), a: e.id, b }))],
        }))
        return e
      },

      link: (a, b, space) =>
        set((s) => {
          if (a === b || s.links.some((l) => isPair(l, a, b))) return s
          return { links: [...s.links, { id: uid(), a, b, ...(space ? { space } : {}) }] }
        }),
      unlink: (a, b) => set((s) => ({ links: s.links.filter((l) => !isPair(l, a, b)) })),

      upsertEvent: (ev) => set((s) => ({ events: putEvent(s.events, asStored(ev)) })),
      deleteEvent: (id) =>
        set((s) => {
          const occ = splitOccurrenceId(id)
          const series = occ && s.events.find((e) => e.id === occ.seriesId && e.repeat)
          if (occ && series) return { events: skipOccurrence(s.events, series, occ.occurrence) }
          // a series goes with its exceptions
          return { events: s.events.filter((e) => e.id !== id && e.seriesId !== id) }
        }),
      changeOccurrence: (occ, next, scope) =>
        set((s) => {
          const series = s.events.find((e) => e.id === occ.seriesId)
          if (!series?.repeat || !occ.occurrence) return { events: putEvent(s.events, asStored({ ...next, id: occ.id })) }
          if (scope === 'this') return { events: putEvent(s.events, asStored({ ...next, id: occ.id, seriesId: series.id, occurrence: occ.occurrence })) }
          return { events: splitSeries(s.events, series, occ, next) }
        }),
      deleteOccurrence: (occ, scope) =>
        set((s) => {
          const series = s.events.find((e) => e.id === occ.seriesId)
          if (!series?.repeat || !occ.occurrence) return { events: s.events.filter((e) => e.id !== occ.id) }
          if (scope === 'this') return { events: skipOccurrence(s.events, series, occ.occurrence) }
          if (scope === 'all' || occ.occurrence <= dateKey(new Date(series.start)))
            return { events: s.events.filter((e) => e.id !== series.id && e.seriesId !== series.id) }
          return { events: endSeriesBefore(s.events, series, occ.occurrence) }
        }),

      checkIn: (kindId, opts = {}) =>
        set((s) => {
          const kind = s.eventKinds.find((k) => k.id === kindId)
          if (!kind) return s
          return { events: [...s.events, newCheckin(kind, { ...opts, id: uid() })] }
        }),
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

      upsertSpace: (sp) =>
        rawSet((s) => ({ spaces: s.spaces.some((x) => x.id === sp.id) ? s.spaces.map((x) => (x.id === sp.id ? sp : x)) : [...s.spaces, sp] })),
      patchSpace: (id, patch) =>
        rawSet((s) => ({
          spaces: s.spaces.map((x) => {
            if (x.id !== id) return x
            const p = typeof patch === 'function' ? patch(x) : patch
            // name/icon/color/shared are shared with every device using this account
            const meta = (['name', 'icon', 'color', 'shared'] as const).some((k) => k in p && p[k] !== x[k])
            return { ...x, ...p, ...(meta && !('metaUpdatedAt' in p) ? { metaUpdatedAt: stampTime() } : {}) }
          }),
        })),
      rekeySpace: (from, to) =>
        rawSet((s) => {
          if (from === to || from === 'local') return s
          const rk = <T extends { space?: string }>(list: T[]) => list.map((r) => (r.space === from ? { ...r, space: to } : r))
          return {
            spaces: s.spaces.map((x) => (x.id === from ? { ...x, id: to } : x)),
            defaultSpace: s.defaultSpace === from ? to : s.defaultSpace,
            entities: rk(s.entities),
            events: rk(s.events),
            notes: rk(s.notes),
            links: rk(s.links),
            goalLogs: rk(s.goalLogs),
            dayNotes: Object.fromEntries(Object.entries(s.dayNotes).map(([d, n]) => [d, n.space === from ? { ...n, space: to } : n])),
            deleted: Object.fromEntries(Object.entries(s.deleted).map(([k, t]) => [k, t.space === from ? { ...t, space: to } : t])),
            views: s.views.map((v) => (v.filter.spaces?.includes(from) ? { ...v, filter: { ...v.filter, spaces: v.filter.spaces.map((x) => (x === from ? to : x)) } } : v)),
          }
        }),
      removeSpace: (id, keepRecords) =>
        rawSet((s) => {
          if (id === 'local') return s
          const inSpace = <T extends { space?: string }>(r: T) => (r.space ?? 'local') === id
          const keep = <T extends { space?: string }>(list: T[]) =>
            keepRecords ? list.map((r) => (inSpace(r) ? { ...r, space: 'local' } : r)) : list.filter((r) => !inSpace(r))
          return {
            spaces: s.spaces.filter((x) => x.id !== id),
            defaultSpace: s.defaultSpace === id ? 'local' : s.defaultSpace,
            entities: keep(s.entities),
            events: keep(s.events),
            notes: keep(s.notes),
            links: keep(s.links),
            goalLogs: keep(s.goalLogs),
            deleted: Object.fromEntries(Object.entries(s.deleted).filter(([, t]) => t.space !== id)),
          }
        }),
      setDefaultSpace: (id) => rawSet({ defaultSpace: id }),
      adoptLocalRecords: (spaceId) =>
        set((s) => {
          // demo records stay on this device
          const move = <T extends { space?: string; batch?: string }>(list: T[]) => list.map((r) => ((r.space ?? 'local') === 'local' && r.batch !== DEMO ? { ...r, space: spaceId } : r))
          const dayNotes = Object.fromEntries(
            Object.entries(s.dayNotes).map(([d, n]) => [d, (n.space ?? 'local') === 'local' && n.batch !== DEMO ? { ...n, space: spaceId, updatedAt: stampTime() } : n]),
          )
          return { entities: move(s.entities), events: move(s.events), notes: move(s.notes), links: move(s.links), goalLogs: move(s.goalLogs), dayNotes }
        }),
      applyRemote: (patch) => {
        applyingRemote = true
        try {
          const s = get()
          const tagged = patch.entities || patch.views
            ? migrateChoicesToTags({ entities: patch.entities ?? s.entities, tags: patch.tags ?? s.tags, views: patch.views ?? s.views })
            : {}
          rawSet({
            ...patch,
            ...tagged,
            ...(patch.types && { types: normalizeTypes(patch.types) }),
            ...((tagged.entities ?? patch.entities) && { entities: (tagged.entities ?? patch.entities)!.map(normalizeEntity) }),
          })
        } finally {
          applyingRemote = false
        }
        // notes from a device that hasn't updated yet: turned into Note records here, which is a
        // change of our own (outside the remote block) so it's pushed back
        const migrated = migrateNotes(get())
        if (Object.keys(migrated).length) rawSet(migrated)
        const checkins = migrateCheckins(get(), { stamp: true })
        if (checkins) rawSet(checkins)
      },

      // Replacing data keeps this device's accounts and spaces. Because these go through the stamping
      // setter, removals become tombstones and propagate to synced spaces like any other edit.
      importData: (d) =>
        set((s) => withNotes({
          ...emptyData(),
          ...d,
          types: normalizeTypes(d.types ?? []),
          eventKinds: d.eventKinds ?? s.eventKinds,
          tags: d.tags ?? [],
          routines: d.routines ?? s.routines,
          sessions: d.sessions ?? s.sessions,
          ...migrateChoicesToTags({ entities: d.entities ?? [], tags: d.tags ?? [], views: d.views ?? [] }),
          entities: (migrateChoicesToTags({ entities: d.entities ?? [], tags: d.tags ?? [], views: [] }).entities ?? d.entities ?? []).map(normalizeEntity),
          imports: s.imports,
          dayNotes: normalizeDayNotes(d.dayNotes),
          notify: { ...DEFAULT_NOTIFY, ...(d.notify ?? {}) },
          calExport: { ...DEFAULT_CAL_EXPORT, ...(d.calExport ?? {}) },
          gcal: s.gcal,
          spaces: s.spaces,
          defaultSpace: s.defaultSpace,
          deleted: s.deleted,
        }, false)),
      setDemo: (on) =>
        set((s) => {
          if (on) {
            if (hasDemo(s)) return s
            const d = demoData()
            return {
              types: [...s.types, ...d.types.filter((t) => !s.types.some((x) => x.id === t.id))],
              views: [...s.views, ...d.views.filter((v) => !s.views.some((x) => x.id === v.id))],
              tags: [...s.tags, ...d.tags.filter((t) => !s.tags.some((x) => x.id === t.id))],
              entities: [...s.entities, ...d.entities],
              events: [...s.events, ...d.events],
              links: [...s.links, ...d.links],
              goalLogs: [...s.goalLogs, ...d.goalLogs],
              dashboardOrder: [...s.dashboardOrder, ...d.dashboardOrder],
            }
          }
          return withoutBatch(s, DEMO)
        }),
      applyImport: (batch, add, update, notes, links) =>
        set((s) => {
          const upd = new Map(update.map((e) => [e.id, e]))
          return {
            entities: [...s.entities.map((e) => upd.get(e.id) ?? e), ...add, ...notes],
            links: [...s.links, ...links],
            imports: [batch, ...s.imports],
          }
        }),
      removeBatch: (id) =>
        set((s) => ({ ...withoutBatch(s, id), imports: s.imports.filter((b) => b.id !== id) })),
      clearAll: () => set((s) => ({ ...emptyData(), gcal: s.gcal, spaces: s.spaces, defaultSpace: s.defaultSpace, deleted: s.deleted, imports: [] })),
      }
    },
    {
      name: 'casebook-v1',
      version: 1,
      partialize: (s) => ({
        types: s.types,
        eventKinds: s.eventKinds,
        tags: s.tags,
        routines: s.routines,
        sessions: s.sessions,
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
        spaces: s.spaces,
        defaultSpace: s.defaultSpace,
        deleted: s.deleted,
        imports: s.imports,
        plannerHours: s.plannerHours,
        appearance: s.appearance,
      }),
      // fill in settings added after the user's data was first saved
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<Data>
        const merged: Store = {
          ...current,
          ...p,
          types: normalizeTypes(p.types ?? current.types),
          eventKinds: p.eventKinds ?? STARTER_KINDS,
          tags: p.tags ?? [],
          routines: p.routines ?? [],
          sessions: p.sessions ?? [],
          entities: (p.entities ?? current.entities).map(normalizeEntity),
          imports: p.imports ?? [],
          dayNotes: normalizeDayNotes(p.dayNotes ?? current.dayNotes),
          notify: { ...DEFAULT_NOTIFY, ...(p.notify ?? {}) },
          calExport: { ...DEFAULT_CAL_EXPORT, ...(p.calExport ?? {}) },
          gcal: { ...DEFAULT_GCAL, ...(p.gcal ?? {}) },
          spaces: p.spaces?.length ? p.spaces : [LOCAL_SPACE],
          defaultSpace: p.defaultSpace ?? 'local',
          deleted: pruneTombstones(p.deleted ?? {}),
          // a theme, bezel or density since removed goes back to the default
          ...(p.appearance ? { appearance: normalizeAppearance(p.appearance) } : {}),
        }
        const tagged = migrateChoicesToTags(merged)
        if (Object.keys(tagged).length) migratedOnLoad = true
        if (p.appearance && JSON.stringify(merged.appearance) !== JSON.stringify(p.appearance)) migratedOnLoad = true
        const notes = migrateNotes({ ...merged, ...tagged })
        if (Object.keys(notes).length) migratedOnLoad = true
        const checkins = migrateCheckins({ ...merged, ...tagged, ...notes }, { stamp: true })
        if (checkins) migratedOnLoad = true
        return migrateSingleAccount({ ...merged, ...tagged, ...notes, ...checkins })
      },
      // a migration only lives in memory until the next save: save right away so it happens once
      onRehydrateStorage: () => (_state, error) => {
        if (error) console.error('Casebook: could not load saved data', error)
        if (migratedOnLoad) queueMicrotask(() => useStore.setState({}))
      },
    },
  ),
)

function isPair(l: Link, a: string, b: string) {
  return (l.a === a && l.b === b) || (l.a === b && l.b === a)
}

/* ---------- repeating events and tasks (see src/lib/repeat.ts) ---------- */

/** What gets stored for an event: a series keeps its rule; an occurrence becomes an exception. */
function asStored(ev: CalEvent): CalEvent {
  const occ = splitOccurrenceId(ev.id)
  if (ev.seriesId || occ) return { ...ev, repeat: undefined, seriesId: ev.seriesId ?? occ!.seriesId, occurrence: ev.occurrence ?? occ!.occurrence }
  return ev
}
const putEvent = (events: CalEvent[], ev: CalEvent) =>
  events.some((x) => x.id === ev.id) ? events.map((x) => (x.id === ev.id ? ev : x)) : [...events, ev]

/** Leave one occurrence out of its series. */
function skipOccurrence(events: CalEvent[], series: CalEvent, occurrence: string): CalEvent[] {
  const id = occurrenceId(series.id, occurrence)
  const cur = events.find((e) => e.id === id)
  const base = cur ?? { ...series, repeat: undefined, outcome: undefined, outcomeBy: undefined, outcomeNote: undefined }
  return putEvent(events, { ...base, id, seriesId: series.id, occurrence, skipped: true })
}

/** End a series just before `occurrence` (dropping that occurrence's and later exceptions). */
function endSeriesBefore(events: CalEvent[], series: CalEvent, occurrence: string): CalEvent[] {
  const rule = series.repeat!
  const first = new Date(series.start)
  const cut = parseISO(occurrence)
  const ended: Repeat = rule.count ? { ...rule, count: countBefore(rule, first, cut) } : { ...rule, until: dateKey(addDays(cut, -1)) }
  return events
    .filter((e) => !(e.seriesId === series.id && (e.occurrence ?? '') >= occurrence))
    .map((e) => (e.id === series.id ? { ...e, repeat: ended } : e))
}

/**
 * "This and following": the series ends before `occ` and a new series starts there with `next`'s
 * details. Later exceptions move to the new series (shifted with it when it moved to another day).
 * From the first occurrence, this is simply an edit of the whole series.
 */
function splitSeries(events: CalEvent[], series: CalEvent, occ: CalEvent, next: CalEvent): CalEvent[] {
  const rule = series.repeat!
  const occStart = new Date(occ.start)
  const nextStart = new Date(next.start)
  const dayShift = Math.round((startOfDay(nextStart).getTime() - startOfDay(occStart).getTime()) / 86400000)
  // the rule as edited, or the old one carried along with the move
  const newRule0 = next.repeat ?? shiftRule(rule, dayShift, nextStart)
  const fromFirst = occ.occurrence! <= dateKey(new Date(series.start))
  const before = fromFirst ? 0 : countBefore(rule, new Date(series.start), parseISO(occ.occurrence!))
  const newRule: Repeat = newRule0.count && !next.repeat ? { ...newRule0, count: Math.max(1, newRule0.count - before) } : newRule0
  const details = {
    ...next,
    outcome: undefined,
    outcomeBy: undefined,
    outcomeNote: undefined,
    seriesId: undefined,
    occurrence: undefined,
    skipped: undefined,
    repeat: newRule,
  }
  const newId = fromFirst ? series.id : uid()
  const newSeries: CalEvent = { ...details, id: newId }
  const rekey = (e: CalEvent): CalEvent => {
    const date = dateKey(addDays(parseISO(e.occurrence!), dayShift))
    return { ...e, id: occurrenceId(newId, date), seriesId: newId, occurrence: date }
  }
  let out = fromFirst ? events : endSeriesBefore(events, series, occ.occurrence!)
  const later = events.filter((e) => e.seriesId === series.id && (e.occurrence ?? '') >= occ.occurrence! && e.id !== occ.id)
  // the occurrence you changed is now the new series' first: its own exception goes
  out = out.filter((e) => e.id !== occ.id && !(e.seriesId === series.id && (e.occurrence ?? '') >= occ.occurrence!))
  out = putEvent(out, newSeries)
  for (const e of later) out = putEvent(out, rekey(e))
  return out
}

/** The task that follows a repeating task: same details and links, next date, not done. */
function nextRepeatTask(t: Entity): Entity | null {
  const rule = t.repeat!
  const due = typeof t.fields.due === 'string' && t.fields.due ? parseISO(t.fields.due) : null
  const start = typeof t.fields.start === 'string' && t.fields.start ? new Date(t.fields.start) : null
  const anchor = start ?? due ?? startOfDay(new Date())
  // from its own date; one long overdue jumps to the first date from today on
  let nextDate = nextOccurrence({ ...rule, until: rule.until, count: undefined }, anchor, anchor)
  const today = startOfDay(new Date())
  if (nextDate && nextDate < today) nextDate = nextOccurrence({ ...rule, count: undefined }, anchor, new Date(today.getTime() - 1))
  if (!nextDate) return null
  if (rule.count && rule.count <= 1) return null
  const fields: Record<string, FieldValue> = { ...t.fields, done: false, completedAt: null, due: dateKey(nextDate) }
  if (start || rule.time) {
    const [h, m] = (rule.time ?? format(start!, 'HH:mm')).split(':').map(Number)
    fields.start = new Date(nextDate.getFullYear(), nextDate.getMonth(), nextDate.getDate(), h, m).toISOString()
    fields.duration = rule.duration ?? t.fields.duration ?? 30
  }
  const ts = now()
  return {
    ...t,
    id: uid(),
    fields,
    createdAt: ts,
    updatedAt: ts,
    repeat: rule.count ? { ...rule, count: rule.count - 1 } : rule,
    repeatedTo: undefined,
    batch: undefined,
    sources: undefined,
  }
}

function purgeEntities(s: Data, doomed0: Set<string>, extra: Partial<Data> = {}): Partial<Data> {
  // a record's own notes go with it: notes linked to nothing else that stays
  const doomed = new Set(doomed0)
  const notesOn = new Map<string, string[]>()
  const noteIds = new Set(s.entities.filter(isNote).map((e) => e.id))
  for (const l of s.links)
    for (const [n, o] of [[l.a, l.b], [l.b, l.a]]) if (noteIds.has(n) && !doomed.has(n)) notesOn.set(n, [...(notesOn.get(n) ?? []), o])
  for (const [n, others] of notesOn) if (others.every((o) => doomed.has(o))) doomed.add(n)
  // a goal's own check-in kind and its check-ins go with it, as its logs did
  const goneKinds = new Set([...doomed].map(goalKindId))
  return {
    ...extra,
    ...(s.eventKinds.some((k) => goneKinds.has(k.id)) ? { eventKinds: (extra.eventKinds ?? s.eventKinds).filter((k) => !goneKinds.has(k.id)) } : {}),
    entities: s.entities.filter((e) => !doomed.has(e.id)),
    links: s.links.filter((l) => !doomed.has(l.a) && !doomed.has(l.b)),
    goalLogs: s.goalLogs.filter((g) => !doomed.has(g.goalId)),
    events: s.events.filter((e) => !e.kind || !goneKinds.has(e.kind)).map((e) =>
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
    eventKinds: s.eventKinds,
    tags: s.tags,
    routines: s.routines,
    sessions: s.sessions,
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
    spaces: s.spaces,
    defaultSpace: s.defaultSpace,
    deleted: s.deleted,
    imports: s.imports,
  }
}

/* ---------- change stamping (local edits → sync metadata) ---------- */

/** Collections that sync. Types and views are shared by every space ("*"). */
export const SYNCED = ['entities', 'events', 'notes', 'links', 'goalLogs', 'types', 'views', 'eventKinds', 'tags', 'routines', 'sessions'] as const
export type SyncedCollection = (typeof SYNCED)[number]
export const SPACELESS: ReadonlySet<SyncedCollection> = new Set(['types', 'views', 'eventKinds', 'tags'])

let lastStamp = 0
/** Strictly increasing ISO timestamps, so two edits in the same millisecond still order. */
export function stampTime(offsetMs = 0): string {
  const t = Math.max(Date.now(), lastStamp + 1)
  lastStamp = t
  return new Date(t + offsetMs).toISOString()
}

export const spaceOf = (r: { space?: string }) => r.space ?? 'local'

type Rec = { id: string; updatedAt?: string; space?: string }

/** Where a new record goes when nothing chose for it. */
function defaultSpaceFor(col: SyncedCollection, r: Rec, s: Data): string {
  const byId = (id: string) => s.entities.find((e) => e.id === id)
  if (col === 'notes') return spaceOf(byId((r as unknown as Note).entityId) ?? { space: s.defaultSpace })
  if (col === 'goalLogs') return spaceOf(byId((r as unknown as GoalLog).goalId) ?? { space: s.defaultSpace })
  // a session lives with its routine, so planning together in a shared space stays shared
  if (col === 'sessions') return spaceOf(s.routines.find((x) => x.id === (r as unknown as PlanSession).routineId) ?? { space: s.defaultSpace })
  if (col === 'links') {
    const l = r as unknown as Link
    return linkSpace(s, byId(l.a), byId(l.b))
  }
  return s.defaultSpace
}

/**
 * A link between records in different spaces is stored with the more private end, so the other
 * space never learns about it: device-only beats an account, and a personal account beats a shared one.
 */
export function linkSpace(s: Pick<Data, 'spaces' | 'defaultSpace'>, a?: { space?: string }, b?: { space?: string }): string {
  const sa = a ? spaceOf(a) : s.defaultSpace
  const sb = b ? spaceOf(b) : s.defaultSpace
  if (sa === sb) return sa
  const rank = (id: string) => {
    const sp = s.spaces.find((x) => x.id === id)
    return !sp || sp.kind === 'local' ? 0 : sp.shared ? 2 : 1
  }
  return rank(sa) <= rank(sb) ? sa : sb
}

function stampChanges(prev: Data, next: Data): Partial<Data> | null {
  let patch: Partial<Data> | null = null
  let deleted: Tombstones | null = null
  const tomb = (key: string, at: string, space: string) => {
    deleted ??= { ...next.deleted }
    deleted[key] = { at, space }
  }
  for (const col of SYNCED) {
    const before = prev[col] as Rec[]
    const after = next[col] as Rec[]
    if (before === after) continue
    const prevById = new Map(before.map((r) => [r.id, r]))
    const ts = stampTime()
    let changed = false
    const out = after.map((r) => {
      const p = prevById.get(r.id)
      if (p === r) return r
      changed = true
      const stamped: Rec = { ...r, updatedAt: ts }
      if (!SPACELESS.has(col)) {
        stamped.space = r.space ?? p?.space ?? defaultSpaceFor(col, r, next)
        // moved to another space: the old space must forget it (tombstone just before the new version)
        if (p && spaceOf(p) !== stamped.space) tomb(`${col}:${r.id}`, new Date(Date.parse(ts) - 1).toISOString(), spaceOf(p))
      }
      return stamped
    })
    const nextIds = new Set(after.map((r) => r.id))
    for (const p of before) if (!nextIds.has(p.id)) tomb(`${col}:${p.id}`, ts, SPACELESS.has(col) ? '*' : spaceOf(p))
    if (changed) (patch ??= {})[col] = out as never
  }
  if (deleted) (patch ??= {}).deleted = deleted
  return patch
}

/** Data (a restored backup) with its old-style notes turned into Note records. */
function withNotes<T extends Partial<Data> & Pick<Data, 'entities' | 'links' | 'notes' | 'dayNotes' | 'tags' | 'deleted'>>(d: T, tombstones: boolean): T {
  return { ...d, ...migrateNotes(d, { tombstones }) }
}

function normalizeDayNotes(d: unknown): Record<string, DayNote> {
  const out: Record<string, DayNote> = {}
  for (const [k, v] of Object.entries((d ?? {}) as Record<string, unknown>)) out[k] = typeof v === 'string' ? { text: v } : (v as DayNote)
  return out
}

function pruneTombstones(t: Tombstones): Tombstones {
  const cutoff = new Date(Date.now() - 120 * 86400000).toISOString()
  return Object.fromEntries(Object.entries(t).filter(([, v]) => v.at >= cutoff))
}

/**
 * Before spaces, one Google account could be connected for calendar sync. Turn that into a space
 * (keeping its calendar and what was synced to it) and put existing records in it.
 */
let migratedOnLoad = false

/** Does any demo record remain? */
export function hasDemo(s: Pick<Data, 'entities' | 'events' | 'notes' | 'views'>) {
  const d = (x: { batch?: string }) => x.batch === DEMO
  return s.entities.some(d) || s.events.some(d) || s.notes.some(d) || s.views.some(d)
}

/**
 * Remove every record of a batch (and whatever hangs off its entities). Goes through the stamping
 * setter, so batch records that reached a synced space are removed on other devices too.
 */
function withoutBatch(s: Data, id: string): Partial<Data> {
  const doomed = new Set(s.entities.filter((e) => e.batch === id).map((e) => e.id))
  const base = purgeEntities(s, doomed)
  const keep = <T extends { batch?: string }>(xs: T[]) => xs.filter((x) => x.batch !== id)
  const used = new Set(base.entities!.map((e) => e.typeId))
  return {
    ...base,
    notes: keep(s.notes),
    links: keep(base.links!),
    goalLogs: keep(base.goalLogs!),
    events: keep(base.events!),
    views: keep(s.views),
    tags: keep(s.tags),
    eventKinds: keep(s.eventKinds),
    types: s.types.filter((t) => t.batch !== id || used.has(t.id)),
    dayNotes: Object.fromEntries(Object.entries(s.dayNotes).filter(([, n]) => n.batch !== id)),
  }
}

function migrateSingleAccount(s: Store): Store {
  if (!s.gcal.connected || !s.gcal.email || s.spaces.some((x) => x.kind === 'google')) return s
  migratedOnLoad = true
  const id = uid()
  const space: Space = {
    id,
    name: s.gcal.email.split('@')[0],
    icon: '🙋',
    color: '#2f7dd1',
    kind: 'google',
    email: s.gcal.email,
    drive: false,
    calendar: true,
    calendarId: s.gcal.calendarId,
    calSynced: Object.fromEntries(Object.entries(s.gcal.synced).map(([k, v]) => [k, v])),
    lastCalSync: s.gcal.lastSync,
  }
  const move = <T extends { space?: string }>(list: T[]) => list.map((r) => (r.space ? r : { ...r, space: id }))
  return {
    ...s,
    spaces: [...s.spaces, space],
    defaultSpace: id,
    entities: move(s.entities),
    events: move(s.events),
    notes: move(s.notes),
    links: move(s.links),
    goalLogs: move(s.goalLogs),
    gcal: { ...s.gcal, connected: false, calendarId: null, synced: {}, email: null },
  }
}

/**
 * Every task has a due date: it's the day the task is on (in the planner's all-day row, or at its
 * time slot). One made or edited without one is due today.
 */
function withDue(e: Entity): Entity {
  if (e.typeId !== 'task' || e.fields.due) return e
  return { ...e, fields: { ...e.fields, due: format(new Date(), 'yyyy-MM-dd') } }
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
  // a task only shows an icon if you gave it one: a default (e.g. a check mark) read as "done"
  return { icon: e.icon || (e.typeId === 'task' ? '' : t.icon), color: e.color || t.color }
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
  /** system: a built-in view of one type (People, Projects): can be hidden or moved, not deleted */
  kind: 'all' | 'system' | 'view'
  label: string
  icon: string
  color: string
  hidden: boolean
}

/** Built-in views, one per type (these first, then your own types), and one for events. */
export const SYSTEM_VIEW_TYPES = ['person', 'project', 'task', 'goal', 'note']

/** The chip bar in display order: saved order first, then anything new, flagged if hidden. */
export function chipList(s: Pick<Data, 'types' | 'views' | 'chipOrder' | 'hiddenChips'>): Chip[] {
  const all: Chip[] = [
    { id: 'all', kind: 'all', label: 'All', icon: '✱', color: 'var(--accent)', hidden: false },
    ...[...SYSTEM_VIEW_TYPES.map((id) => s.types.find((t) => t.id === id)), ...s.types.filter((t) => !SYSTEM_VIEW_TYPES.includes(t.id))]
      .filter((t) => !!t)
      .map((t) => ({ id: 'type:' + t.id, kind: 'system' as const, label: t.plural, icon: t.icon, color: t.color, hidden: false })),
    { id: 'type:' + EVENTS, kind: 'system', label: EVENTS_LOOK.plural, icon: EVENTS_LOOK.icon, color: EVENTS_LOOK.color, hidden: false },
    ...s.views.map((v) => ({ id: 'view:' + v.id, kind: 'view' as const, label: v.name, icon: v.icon, color: v.color, hidden: false })),
  ]
  const byId = new Map(all.map((c) => [c.id, c]))
  const ordered = [...s.chipOrder.filter((id) => byId.has(id)), ...all.map((c) => c.id).filter((id) => !s.chipOrder.includes(id))]
  return ordered.map((id) => ({ ...byId.get(id)!, hidden: id !== 'all' && s.hiddenChips.includes(id) }))
}

/** Every event as it appears on the calendar (series expanded into occurrences, about a year either side of today). */
export function useOccurrences(): CalEvent[] {
  const events = useStore((s) => s.events)
  return useMemo(() => allOccurrences(events), [events])
}
