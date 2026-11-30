import { addDays, format, setHours, setMinutes, startOfDay, subDays } from 'date-fns'
import type { Data } from './store'
import { migrateChoicesToTags } from './lib/fields'
import { migrateNotes } from './lib/notes'
import type { CalEvent, Entity, EntityType, EventKind, GoalLog, Link, Note, SavedView, Tag } from './types'

const PHONE_LABELS = ['mobile', 'home', 'work', 'other']
const EMAIL_LABELS = ['personal', 'work', 'other']
const DATE_LABELS = ['💍 Anniversary', '✨ First met', '🏡 Moved in', '🎓 Graduation', '🕯️ Remembrance']

/**
 * Built-in types. `core` fields are part of the data model (the app relies on them, imports fill
 * them): they're defined here and can't be renamed, retyped or deleted. `system` fields are managed
 * by dedicated UI. The rest are starting suggestions you can edit or remove.
 */
export const BUILTIN_TYPES: EntityType[] = [
  {
    id: 'person',
    name: 'Person',
    plural: 'People',
    icon: '👤',
    color: '#2f7dd1',
    builtin: true,
    fields: [
      { key: 'phones', label: 'Phone', type: 'phones', labels: PHONE_LABELS, core: true, hint: 'Call and text buttons; matching when importing contacts' },
      { key: 'emails', label: 'Email', type: 'emails', labels: EMAIL_LABELS, core: true, hint: 'Email button; matching when importing contacts' },
      { key: 'birthday', label: 'Birthday', type: 'date', core: true, hint: 'Upcoming birthdays on the planner and in calendar reminders' },
      { key: 'dates', label: 'Important dates', type: 'dates', labels: DATE_LABELS, core: true, hint: 'Anniversaries and other yearly days: planner, coming up, planning sessions and calendar reminders' },
      { key: 'address', label: 'Address', type: 'longtext', core: true, hint: 'Filled in by contact imports' },
      { key: 'company', label: 'Company', type: 'text', core: true, hint: 'Filled in by contact imports' },
      { key: 'tags', label: 'Tags', type: 'tags', core: true, hint: 'Friend, Family, Ward… labels to filter, build views and act on in bulk' },
      { key: 'howWeMet', label: 'How we met', type: 'longtext' },
    ],
  },
  {
    id: 'project',
    name: 'Project',
    plural: 'Projects',
    icon: '📁',
    color: '#8a56cc',
    builtin: true,
    fields: [
      { key: 'status', label: 'Status', type: 'select', options: ['Planning', 'Active', 'On hold', 'Done'], core: true, hint: '“Done” projects drop off upcoming deadlines' },
      { key: 'dueDate', label: 'Due date', type: 'date', core: true, hint: 'Upcoming deadlines on the planner' },
      { key: 'tags', label: 'Tags', type: 'tags', core: true, hint: 'Labels to filter, build views and act on in bulk' },
      { key: 'summary', label: 'Summary', type: 'longtext' },
    ],
  },
  {
    id: 'goal',
    name: 'Goal',
    plural: 'Goals',
    icon: '🎯',
    color: '#d1702f',
    builtin: true,
    fields: [
      { key: 'tags', label: 'Tags', type: 'tags', core: true, hint: 'Health, Fitness… shown on the goal’s widget' },
      { key: 'source', label: 'Progress from', type: 'select', options: ['manual', 'events', 'tasks'], system: true },
      { key: 'target', label: 'Target', type: 'number', system: true },
      { key: 'unit', label: 'Unit', type: 'text', system: true },
      { key: 'period', label: 'Per', type: 'select', options: ['day', 'week', 'month', 'total'], system: true },
      { key: 'widget', label: 'Widget', type: 'select', options: ['progress', 'streak', 'chart'], system: true },
      { key: 'showOnDashboard', label: 'Show on dashboard', type: 'checkbox', system: true },
      { key: 'kindId', label: 'Event kind', type: 'text', system: true },
      { key: 'measure', label: 'Measure', type: 'text', system: true },
      { key: 'recordType', label: 'Record type', type: 'text', system: true },
      { key: 'why', label: 'Why this matters', type: 'longtext' },
    ],
  },
  {
    id: 'task',
    name: 'Task',
    plural: 'Tasks',
    icon: '📋',
    color: '#1f8a5c',
    builtin: true,
    fields: [
      { key: 'done', label: 'Done', type: 'checkbox', system: true },
      { key: 'due', label: 'Due', type: 'date', core: true, hint: 'Today, overdue and the calendar entry for “any time” tasks' },
      { key: 'priority', label: 'Priority', type: 'select', options: ['Low', 'Normal', 'High'], core: true, hint: 'High priority is highlighted' },
      { key: 'assignee', label: 'Assignee', type: 'person', core: true, hint: 'Who’s doing it: their emoji or initials on the task, and a filter in the Library' },
      { key: 'tags', label: 'Tags', type: 'tags' },
      { key: 'completedAt', label: 'Completed at', type: 'text', system: true },
      { key: 'start', label: 'Scheduled start', type: 'text', system: true },
      { key: 'duration', label: 'Duration (min)', type: 'number', system: true },
    ],
  },
  {
    // the text is the record's title; see src/lib/notes.ts
    id: 'note',
    name: 'Note',
    plural: 'Notes',
    icon: '📝',
    color: '#b08a2e',
    builtin: true,
    fields: [
      { key: 'at', label: 'When', type: 'text', system: true },
      { key: 'pinned', label: 'Pinned', type: 'checkbox', system: true },
      { key: 'tags', label: 'Tags', type: 'tags', core: true, hint: 'Ideas, Plan, Gift ideas… labels to filter and build views' },
    ],
  },
]

/**
 * Starter event kinds (fixed IDs, so every device starts with the same ones). Edit or delete freely.
 */
export const STARTER_KINDS: EventKind[] = [
  {
    id: 'kind-workout',
    name: 'Workout',
    icon: '🏋️',
    color: '#1f8a5c',
    outcome: 'required',
    fields: [
      { key: 'activity', label: 'Activity', type: 'select', options: ['Run', 'Lift', 'Swim', 'Bike', 'Walk', 'Other'] },
      { key: 'distance', label: 'Distance (mi)', type: 'number' },
    ],
  },
  { id: 'kind-together', name: 'Time together', icon: '☕', color: '#d1702f', outcome: 'auto', fields: [] },
  // calls, texts and emails from a person's page, logged when you come back and say you reached them
  {
    id: 'kind-reachout',
    name: 'Reach out',
    icon: '💬',
    color: '#4a8fa8',
    outcome: 'log',
    fields: [{ key: 'channel', label: 'How', type: 'select', options: ['Call', 'Text', 'Email', 'Message left'] }],
  },
  {
    id: 'kind-food',
    name: 'Food log',
    icon: '🍽️',
    color: '#c9a227',
    outcome: 'log',
    fields: [
      { key: 'calories', label: 'Calories', type: 'number' },
      { key: 'protein', label: 'Protein (g)', type: 'number' },
      { key: 'carbs', label: 'Carbs (g)', type: 'number' },
      { key: 'fat', label: 'Fat (g)', type: 'number' },
    ],
  },
]

const CUSTOM_EXAMPLE: EntityType = {
  id: 'book',
  name: 'Book',
  plural: 'Books',
  icon: '📚',
  color: '#b3407d',
  fields: [
    { key: 'author', label: 'Author', type: 'text' },
    { key: 'status', label: 'Status', type: 'select', options: ['Want to read', 'Reading', 'Finished'] },
    { key: 'rating', label: 'Rating (1-5)', type: 'number' },
  ],
}

export const DEMO = 'demo'

/** Demo records, all in batch `demo` and kept on this device, so they never sync and can be removed in one go. */
export type DemoData = Pick<Data, 'types' | 'entities' | 'notes' | 'events' | 'links' | 'goalLogs' | 'dayNotes' | 'dashboardOrder' | 'views' | 'tags'>

export function demoData(): DemoData {
  const today = startOfDay(new Date())
  const d = (offset: number) => format(addDays(today, offset), 'yyyy-MM-dd')
  const at = (offset: number, h: number, m = 0) =>
    setMinutes(setHours(addDays(today, offset), h), m).toISOString()
  const ts = (offset: number) => addDays(today, offset).toISOString()

  // unique per install, so demo records on two devices never collide when they sync
  let n = 0
  const install = Math.random().toString(36).slice(2, 7)
  const id = (p: string) => `${p}-${install}-${++n}`

  const ent = (typeId: string, title: string, fields: Entity['fields'], created = -20): Entity => ({
    id: id(typeId),
    typeId,
    title,
    fields,
    tags: [],
    createdAt: ts(created),
    updatedAt: ts(created),
  })

  const close: Tag = { id: 'tag-demo-close', name: 'Close friend', icon: '⭐', color: '#d18a2f', batch: DEMO }
  const church: Tag = { id: 'tag-demo-ward', name: 'Ward', icon: '⛪', color: '#4f8a5b', batch: DEMO }
  const side: Tag = { id: 'tag-demo-side', name: 'Side project', icon: '🛠️', color: '#7a5bd1', batch: DEMO }

  const sam = ent('person', 'Sam Rivera', {
    tags: [close.id],
    relationship: 'Friend',
    phones: [{ label: 'mobile', value: '555-0142' }],
    birthday: format(addDays(today, 12), 'yyyy-MM-dd'),
    howWeMet: 'College roommate. Bonded over terrible pickup basketball.',
  })
  const jordan = ent('person', 'Jordan Lee', {
    relationship: 'Colleague',
    emails: [{ label: 'work', value: 'jordan@example.com' }],
    howWeMet: 'Started on the same team in 2023.',
  })
  const grandma = ent('person', 'Grandma Ruth', {
    tags: [close.id, church.id],
    relationship: 'Family',
    phones: [{ label: 'home', value: '555-0199' }],
    dates: [{ label: '💍 Wedding anniversary', value: `1962-${format(addDays(today, 9), 'MM-dd')}` }],
  })

  const website = ent('project', 'Personal website', {
    status: 'Active',
    dueDate: d(21),
    summary: 'Rebuild portfolio site with a blog.',
    tags: [side.id],
  })

  const goalFriends = ent('goal', 'Connect with friends', {
    category: 'Relationships',
    source: 'events',
    target: 2,
    unit: 'hangouts',
    period: 'week',
    widget: 'progress',
    showOnDashboard: true,
    why: 'Friendships need regular time together.',
  })
  const goalRun = ent('goal', 'Run 15 miles a week', {
    category: 'Fitness',
    source: 'manual',
    target: 15,
    unit: 'miles',
    period: 'week',
    widget: 'chart',
    showOnDashboard: true,
  })
  const goalWater = ent('goal', 'Drink 8 glasses of water', {
    category: 'Health',
    source: 'manual',
    target: 8,
    unit: 'glasses',
    period: 'day',
    widget: 'streak',
    showOnDashboard: true,
  })
  const goalWorkout = ent('goal', 'Work out 3× a week', {
    category: 'Fitness',
    source: 'kind',
    kindId: 'kind-workout',
    measure: 'count',
    target: 3,
    unit: 'workouts',
    period: 'week',
    widget: 'progress',
    showOnDashboard: true,
  })
  const goalSite = ent('goal', 'Ship the website', {
    category: 'Career',
    source: 'tasks',
    target: 5,
    unit: 'tasks',
    period: 'total',
    widget: 'progress',
    showOnDashboard: true,
  })

  const task = (title: string, due: string | null, done = false, priority = 'Normal') =>
    ent('task', title, { due, done, priority, completedAt: done ? ts(-2) : null })

  const tGift = task("Buy Sam's birthday gift", d(7), false, 'High')
  const tCallGma = task('Call Grandma', d(0))
  tCallGma.fields.start = at(0, 17, 30)
  tCallGma.fields.duration = 30
  const tDomain = task('Register domain', d(-3), true)
  const tDesign = task('Sketch homepage layout', d(-1), true)
  const tBlog = task('Write first blog post', d(4))
  const tDeploy = task('Set up hosting & deploy', d(10))
  const tReview = task('Ask Jordan to review site', d(14))
  const tGroceries = task('Groceries', d(0), false, 'Low')

  const book = ent('book', 'The Road Less Traveled', { author: 'M. Scott Peck', status: 'Reading' })

  // per-record looks
  Object.assign(sam, { icon: '🏀', color: '#d1702f' })
  Object.assign(jordan, { icon: '💼', color: '#5b5fc7' })
  Object.assign(grandma, { icon: '👵', color: '#b3407d' })
  Object.assign(website, { icon: '🌐', color: '#4a8fa8' })
  Object.assign(goalFriends, { icon: '🤝', color: '#d14545' })
  Object.assign(goalRun, { icon: '🏃', color: '#1f8a5c' })
  Object.assign(goalWater, { icon: '💧', color: '#2f7dd1' })
  Object.assign(goalSite, { icon: '🚀', color: '#8a56cc' })

  const entities = [
    sam, jordan, grandma, website, goalFriends, goalRun, goalWater, goalWorkout, goalSite,
    tGift, tCallGma, tDomain, tDesign, tBlog, tDeploy, tReview, tGroceries, book,
  ]

  const L = (a: Entity, b: Entity): Link => ({ id: id('link'), a: a.id, b: b.id })
  const links: Link[] = [
    L(tGift, sam),
    L(tCallGma, grandma),
    L(goalFriends, sam),
    L(goalFriends, grandma),
    ...[tDomain, tDesign, tBlog, tDeploy, tReview].map((t) => L(t, website)),
    ...[tDomain, tDesign, tBlog, tDeploy, tReview].map((t) => L(t, goalSite)),
    L(tReview, jordan),
    L(website, goalSite),
    L(book, sam),
  ]

  const notes: Note[] = [
    { id: id('note'), entityId: sam.id, text: 'Gift ideas: vintage Lakers jersey, good pour-over coffee set, anything from that ramen place downtown.', createdAt: ts(-15), pinned: true },
    { id: id('note'), entityId: sam.id, text: 'Allergic to shellfish. Has a dog named Biscuit.', createdAt: ts(-30), pinned: true },
    { id: id('note'), entityId: sam.id, text: 'Mentioned he is thinking about switching jobs — ask how interviews went.', createdAt: ts(-6) },
    { id: id('note'), entityId: grandma.id, text: 'Loves hearing about the garden. Ask about her hip.', createdAt: ts(-10) },
    { id: id('note'), entityId: book.id, text: 'Sam recommended this one.', createdAt: ts(-8) },
  ]

  const ev = (title: string, start: string, end: string, entityIds: string[], extra: Partial<CalEvent> = {}): CalEvent => ({
    id: id('ev'),
    title,
    start,
    end,
    entityIds,
    ...extra,
  })

  const events: CalEvent[] = [
    ev('Pickup basketball with Sam', at(-9, 18), at(-9, 20), [sam.id], { location: 'Rec center', kind: 'kind-together' }),
    ev('Lunch with Jordan', at(-2, 12), at(-2, 13), [jordan.id], { location: 'Thai Garden', kind: 'kind-together', outcome: 'cancelled', outcomeBy: 'them', outcomeNote: 'Sick kid' }),
    ev('Run', at(-3, 6, 30), at(-3, 7, 15), [goalRun.id], { kind: 'kind-workout', fields: { activity: 'Run', distance: 3.1 }, outcome: 'happened' }),
    ev('Lift', at(-1, 17, 30), at(-1, 18, 30), [], { kind: 'kind-workout', fields: { activity: 'Lift' } }),
    ev('Morning run', at(0, 6, 30), at(0, 7, 15), [goalRun.id], { kind: 'kind-workout', fields: { activity: 'Run' } }),
    ev('Deep work: website', at(0, 9), at(0, 11, 30), [website.id, goalSite.id]),
    ev('Coffee with Sam', at(0, 15), at(0, 16), [sam.id], { location: 'Blue Door Café', description: 'Ask about the job interviews.', kind: 'kind-together' }),
    ev('Team standup', at(0, 10), at(0, 10, 30), [jordan.id]),
    ev('Dinner at Grandma’s', at(2, 18), at(2, 20), [grandma.id], { kind: 'kind-together' }),
  ]

  const goalLogs: GoalLog[] = []
  // running history: ~ last 6 weeks
  for (let i = 42; i >= 1; i--) {
    if (i % 2 === 0 || i % 7 === 3) {
      goalLogs.push({ id: id('log'), goalId: goalRun.id, date: format(subDays(today, i), 'yyyy-MM-dd'), value: 3 + ((i * 7) % 3) })
    }
  }
  goalLogs.push({ id: id('log'), goalId: goalRun.id, date: d(0), value: 3 })
  // water: streak of recent days
  for (let i = 9; i >= 1; i--) {
    goalLogs.push({ id: id('log'), goalId: goalWater.id, date: format(subDays(today, i), 'yyyy-MM-dd'), value: i === 6 ? 5 : 8 })
  }
  goalLogs.push({ id: id('log'), goalId: goalWater.id, date: d(0), value: 3 })

  const tag = <T extends object>(xs: T[]) => xs.map((x) => ({ ...x, batch: DEMO, space: 'local' }))
  // the demo still describes relationships and goal categories the old way: the migration turns them into tags
  const views = DEMO_VIEWS.map((v) => ({ ...v, batch: DEMO }))
  const migrated = migrateChoicesToTags({ entities, tags: [close, church, side], views })
  const demoTags = (migrated.tags ?? [close, church, side]).map((t) => ({ ...t, batch: DEMO }))
  // the demo's notes are written the old way too: the migration turns them into Note records
  const asNotes = migrateNotes(
    {
      entities: tag(migrated.entities ?? entities),
      links: tag(links),
      notes: tag(notes),
      dayNotes: { [d(0)]: { text: 'Focus: finish homepage sketch, be present with Sam.', batch: DEMO, space: 'local' } },
      tags: demoTags,
      deleted: {},
    },
    { tombstones: false, planTag: false },
  )
  return {
    types: [{ ...CUSTOM_EXAMPLE, batch: DEMO }],
    entities: asNotes.entities!,
    notes: [],
    events: tag(events),
    links: asNotes.links!,
    goalLogs: tag(goalLogs),
    dayNotes: {},
    dashboardOrder: [goalWorkout.id, goalFriends.id, goalRun.id, goalWater.id, goalSite.id],
    views: migrated.views ?? views,
    tags: demoTags,
  }
}

const DEMO_VIEWS: SavedView[] = [
  {
    id: 'view-friends',
    name: 'Friends & family',
    icon: '🫶',
    color: '#d14545',
    filter: {
      types: ['person'],
      conditions: [
        { id: 'c1', field: 'relationship', op: 'is', value: 'Friend' },
        { id: 'c2', field: 'relationship', op: 'is', value: 'Family' },
      ],
      match: 'any',
      linkedTo: [],
      sort: 'title',
    },
  },
  {
    id: 'view-reach-out',
    name: 'Reach out',
    icon: '⏳',
    color: '#c9a227',
    filter: {
      types: ['person'],
      conditions: [{ id: 'c1', field: '_lastContact', op: 'olderThan', value: '7' }],
      match: 'all',
      linkedTo: [],
      sort: 'lastContact',
    },
  },
  {
    id: 'view-active',
    name: 'Active projects',
    icon: '🔨',
    color: '#8a56cc',
    filter: {
      types: ['project'],
      conditions: [{ id: 'c1', field: 'status', op: 'is', value: 'Active' }],
      match: 'all',
      linkedTo: [],
    },
  },
]
