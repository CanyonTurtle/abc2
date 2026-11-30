// Replays the phone situations that have broken the app before, in a headless browser:
// keyboards (Safari and the iPhone Home Screen app), iOS's short viewport, the Library's
// select → bulk edit / tag / delete flows, repeating events and tasks, and appearance settings. Each check prints ✓ or ✗; exits non-zero on any ✗.
//
//   npm run check:phone          (builds first, then serves dist/ on a spare port)
//
// iOS is simulated: navigator.standalone, the screen size and visualViewport are faked to match what
// real devices reported (see the notes at the top of src/lib/viewport.ts). When a device does
// something new, add it here as a scenario before fixing it.
import { spawn } from 'node:child_process'
import { chromium, devices } from 'playwright'

const PORT = 4191
const U = `http://localhost:${PORT}/`
const iPhone = devices['iPhone 13']
let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? `  (${detail})` : ''}`)
}

/** Fake an iPhone Home Screen app with this screen size. (Init scripts are sent as source, so values
 * travel as an argument, not a closure.) */
const homeScreen = (w, h) => [
  ([w, h]) => {
    Object.defineProperty(navigator, 'standalone', { get: () => true })
    Object.defineProperty(screen, 'width', { get: () => w })
    Object.defineProperty(screen, 'height', { get: () => h })
  },
  [w, h],
]
const fakeViewport = () => {
  const vv = new EventTarget()
  let kb = 0
  let pan = 0
  Object.defineProperty(vv, 'height', { get: () => innerHeight - kb })
  Object.defineProperty(vv, 'width', { get: () => innerWidth })
  Object.defineProperty(vv, 'offsetTop', { get: () => pan })
  Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true })
  // a keyboard that shrinks the visual viewport (Safari), or iOS sliding the page (Home Screen app)
  window.__kb = (h) => ((kb = h), vv.dispatchEvent(new Event('resize')))
  window.__pan = (y) => ((pan = y), vv.dispatchEvent(new Event('scroll')))
}

async function page(browser, ctxOpts, ...init) {
  const ctx = await browser.newContext({ ...iPhone, ...ctxOpts })
  for (const it of init) await (Array.isArray(it) ? ctx.addInitScript(it[0], it[1]) : ctx.addInitScript(it))
  const p = await ctx.newPage()
  p.errors = []
  p.on('pageerror', (e) => p.errors.push(e.message))
  await p.goto(U)
  await p.click('text=Try it with demo data')
  await p.waitForTimeout(300)
  return p
}

/** Library → select all → Bulk actions → Add tags → focus the tag search. */
async function openAddTags(p) {
  await p.goto(U + '#/library')
  await p.click('.library-head >> text=Select')
  await p.click('.select-head >> text=All')
  await p.click('.bulk-bar >> text=Bulk actions')
  await p.click('.action-sheet >> text=Add tags')
  await p.click('.modal .tag-add')
  await p.waitForTimeout(200)
}
const box = async (p, sel) => p.locator(sel).first().boundingBox()

async function main() {
  const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { stdio: 'ignore' })
  try {
    let up = false
    for (let i = 0; i < 75 && !up; i++) {
      try {
        up = (await fetch(U)).ok
      } catch {
        await new Promise((r) => setTimeout(r, 200))
      }
    }
    if (!up) throw new Error(`the preview server didn't start on port ${PORT}`)
    const browser = await chromium.launch()

    // 1. Safari: the keyboard shrinks the visual viewport
    {
      const p = await page(browser, {}, fakeViewport)
      await openAddTags(p)
      await p.evaluate(() => window.__kb(336))
      await p.waitForTimeout(500)
      const visible = await p.evaluate(() => innerHeight - 336)
      const m = await box(p, '.modal')
      const review = await box(p, '.modal-foot .btn.primary')
      check('Safari keyboard: sheet ends above it', m.y + m.height <= visible + 1, `sheet bottom ${Math.round(m.y + m.height)}, visible ${visible}`)
      check('Safari keyboard: Review button visible', review.y + review.height <= visible, `${Math.round(review.y + review.height)}`)
      await p.evaluate(() => window.__kb(0))
      await p.waitForTimeout(400)
      const m2 = await box(p, '.modal')
      check('Safari keyboard closed: sheet back to the bottom', Math.abs(m2.y + m2.height - (await p.evaluate(() => innerHeight))) <= 1)
      check('Safari: no page errors', !p.errors.length, p.errors.join('; '))
      await p.context().close()
    }

    // 2. iPhone Home Screen app reporting the viewport a status bar too short (956 → 894)
    {
      const p = await page(browser, { viewport: { width: 440, height: 894 } }, homeScreen(440, 956))
      const app = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--app-h'))
      const nav = await box(p, '.nav')
      check('short viewport: app sized from the screen', app.trim() === '956px', app)
      check('short viewport: tab bar at the real bottom edge', Math.abs(nav.y + nav.height - 956) <= 1, `${Math.round(nav.y + nav.height)}`)
      await p.context().close()
    }

    // 3. iPhone Home Screen app: no keyboard reported, iOS slides the page up instead
    {
      const p = await page(browser, { viewport: { width: 440, height: 956 } }, homeScreen(440, 956), fakeViewport)
      await openAddTags(p)
      await p.evaluate(() => window.__pan(330))
      await p.waitForTimeout(500)
      const keyboardTop = 956 * 0.56
      const onScreen = (y) => y - 330
      const m = await box(p, '.modal')
      const input = await box(p, '.modal .tag-panel input')
      const review = await box(p, '.modal-foot .btn.primary')
      check('Home Screen keyboard: sheet ends above it', onScreen(m.y + m.height) <= keyboardTop + 1, `sheet ${Math.round(onScreen(m.y))}–${Math.round(onScreen(m.y + m.height))}, keyboard from ${Math.round(keyboardTop)}`)
      check('Home Screen keyboard: sheet isn\'t squashed', m.height > 300, `${Math.round(m.height)}px tall`)
      check('Home Screen keyboard: search field and Review visible', onScreen(input.y) >= 0 && onScreen(review.y + review.height) <= keyboardTop)
      await p.evaluate(() => (document.activeElement.blur(), window.__pan(0)))
      await p.waitForTimeout(500)
      const m2 = await box(p, '.modal')
      check('Home Screen keyboard closed: sheet back to full height', Math.abs(m2.y + m2.height - 956) <= 1, `${Math.round(m2.y + m2.height)}`)
      await p.context().close()
    }

    // 4. Library: select, bulk edit a field, tag, delete
    {
      const p = await page(browser, {})
      await p.goto(U + '#/library')
      const sam = p.locator('.result', { hasText: 'Sam Rivera' })
      const b = await sam.boundingBox()
      await p.mouse.move(b.x + 100, b.y + 20)
      await p.mouse.down()
      await p.waitForTimeout(600)
      await p.mouse.up()
      check('long-press selects without opening the record', p.url().endsWith('#/library') && (await sam.getAttribute('aria-checked')) === 'true')
      await p.click('.select-head >> text=All')
      const total = await p.locator('.result').count()

      await p.click('.bulk-bar >> text=Bulk actions')
      await p.click('.action-sheet >> text=Edit a field')
      const field = p.locator('.modal select').first()
      const met = (await field.locator('option').allTextContents()).find((o) => o.startsWith('How we met'))
      await field.selectOption({ label: met })
      await p.locator('.modal .bulk-value textarea').fill('School')
      await p.click('text=Review…')
      const lines = (await p.locator('.bulk-summary li').allTextContents()).join(' | ')
      // Sam and Jordan have a story already, Grandma doesn't; tasks, goals… have no such field
      check('bulk edit: confirm counts changes, replacements and skipped', /3 records will have How we met set to “School”.*2 of them have a value.*records are skipped/.test(lines), lines)
      check('bulk edit: says it can\'t be undone', /can’t be undone/.test(await p.textContent('.undo-warning')))
      await p.locator('.modal-foot button', { hasText: /^Change 3 records/ }).click()

      await p.click('.bulk-bar >> text=Bulk actions')
      await p.click('.action-sheet >> text=Add tags')
      await p.click('.modal .tag-add')
      await p.fill('.modal .tag-panel input', 'Checked tag')
      await p.keyboard.press('Enter')
      await p.click('text=Review…')
      await p.locator('.modal-foot button', { hasText: /^Tag \d+ record/ }).click()
      await p.waitForTimeout(200)
      const st = await p.evaluate(() => JSON.parse(localStorage.getItem('casebook-v1')).state)
      const tag = st.tags.find((t) => t.name === 'Checked tag')
      const tagged = st.entities.filter((e) => Object.values(e.fields).some((v) => Array.isArray(v) && v.includes(tag?.id))).length
      check('bulk tag: every selected record tagged (types without a Tags field get one)', tagged === total, `${tagged} of ${total}`)

      await p.click('.select-head >> text=None')
      const doomed = (await p.locator('.result .result-title').first().textContent()).trim()
      // its own notes (linked to nothing else) go with it
      const ownNotes = await p.evaluate((title) => {
        const s = JSON.parse(localStorage.getItem('casebook-v1')).state
        const id = s.entities.find((e) => e.title === title)?.id
        const on = (n) => s.links.filter((l) => l.a === n || l.b === n).map((l) => (l.a === n ? l.b : l.a))
        return s.entities.filter((e) => e.typeId === 'note' && on(e.id).length && on(e.id).every((x) => x === id)).length
      }, doomed)
      await p.locator('.result').first().click()
      await p.click('.bulk-bar >> text=Bulk actions')
      await p.click('.action-sheet >> text=Delete')
      await p.locator('.modal button.btn.danger').click()
      await p.waitForTimeout(200)
      const left = await p.locator('.result').count()
      check('bulk delete removes the selected record (and its own notes)', left === total - 1 - ownNotes, `${doomed}: ${total} → ${left}, ${ownNotes} notes`)
      check('Library: no page errors', !p.errors.length, p.errors.join('; '))
      await p.context().close()
    }

    // 5. Repeats: a weekly series shows on later weeks, an outcome is one occurrence, ticking a repeating
    //    task creates the next one, and later repeats of a task show as previews
    {
      const p = await page(browser, {})
      await p.evaluate(() => {
        const x = JSON.parse(localStorage.getItem('casebook-v1'))
        const s = new Date()
        s.setHours(10, 0, 0, 0)
        x.state.events.push({ id: 'chk-series', title: 'Check series', start: s.toISOString(), end: new Date(s.getTime() + 3600000).toISOString(), entityIds: [], space: 'local', repeat: { every: 'week', interval: 1 } })
        x.state.entities.push({ id: 'chk-task', typeId: 'task', title: 'Check task', tags: [], createdAt: s.toISOString(), updatedAt: s.toISOString(), space: 'local', fields: { done: false, due: s.toISOString().slice(0, 10), start: s.toISOString(), duration: 30 }, repeat: { every: 'day', interval: 1, time: '10:00', duration: 30 } })
        localStorage.setItem('casebook-v1', JSON.stringify(x))
      })
      await p.reload()
      const day = (n) => {
        const d = new Date()
        d.setDate(d.getDate() + n)
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      }
      await p.goto(U + '#/?d=' + day(7))
      await p.waitForTimeout(300)
      check('repeats: a weekly event shows a week later', (await p.locator('.on-screen .event', { hasText: 'Check series' }).count()) === 1)
      check('repeats: a repeating task previews on later days', (await p.locator('.on-screen .event.preview', { hasText: 'Check task' }).count()) === 1)
      await p.locator('.on-screen .event', { hasText: 'Check series' }).click()
      await p.locator('.outcome-seg button', { hasText: 'Happened' }).click()
      await p.click('.modal-foot >> text=Save')
      await p.waitForTimeout(200)
      let st = await p.evaluate(() => JSON.parse(localStorage.getItem('casebook-v1')).state)
      const ex = st.events.filter((e) => e.seriesId === 'chk-series')
      check('repeats: an outcome is stored for that occurrence only', ex.length === 1 && ex[0].outcome === 'happened' && !st.events.find((e) => e.id === 'chk-series').outcome)
      await p.goto(U + '#/?d=' + day(0))
      await p.waitForTimeout(300)
      await p.locator('.on-screen .event', { hasText: 'Check task' }).locator('.ev-check').click()
      await p.waitForTimeout(200)
      st = await p.evaluate(() => JSON.parse(localStorage.getItem('casebook-v1')).state)
      const tasks = st.entities.filter((e) => e.title === 'Check task')
      check('repeats: ticking a repeating task creates the next one', tasks.length === 2 && tasks.some((t) => !t.fields.done && t.fields.due === day(1) && t.repeat))
      check('repeats: no page errors', !p.errors.length, p.errors.join('; '))
      await p.context().close()
    }

    // 6. Appearance: every density and bezel fits the narrowest phone, and a theme applies its colours
    {
      const p = await page(browser, devices['iPhone SE'])
      const wide = []
      for (const density of ['compact', 'comfortable'])
        for (const bezel of ['sharp', 'bevel', 'glass']) {
          await p.evaluate(
            ([density, bezel]) => {
              const x = JSON.parse(localStorage.getItem('casebook-v1'))
              x.state.appearance = { accent: '#2463b8', mode: 'dark', bezel, density }
              localStorage.setItem('casebook-v1', JSON.stringify(x))
            },
            [density, bezel],
          )
          for (const r of ['#/', '#/planner', '#/library', '#/goals', '#/settings/appearance']) {
            await p.goto(U + r)
            await p.reload()
            await p.waitForTimeout(200)
            const over = await p.evaluate(() =>
              [...document.querySelectorAll('body *')]
                .filter((el) => {
                  const b = el.getBoundingClientRect()
                  if (!b.width || getComputedStyle(el).position === 'fixed' || el.closest('.timeline-scroll,.chip-bar,.picker-chips,.month-grid')) return false
                  // what's visible: clipped by any ancestor that hides its overflow
                  let right = b.right
                  for (let a = el.parentElement; a; a = a.parentElement) if (getComputedStyle(a).overflowX !== 'visible') right = Math.min(right, a.getBoundingClientRect().right)
                  return right > innerWidth + 1
                })
                .map((el) => String(el.className || el.tagName).slice(0, 24)),
            )
            if (over.length) wide.push(`${density}/${bezel} ${r}: ${over[0]}`)
          }
        }
      check('appearance: nothing wider than an iPhone SE at any density', !wide.length, wide.slice(0, 3).join('; '))
      const accent = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())
      // a dark blue accent is lightened for dark mode, staying blue
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16))
      check('appearance: the accent colour is applied (lightened in dark mode)', b > r && b > g && b > 200, accent)
      // a theme, bezel or density that was removed goes back to the default
      await p.evaluate(() => {
        const x = JSON.parse(localStorage.getItem('casebook-v1'))
        x.state.appearance = { theme: 'ocean', mode: 'light', bezel: 'soft', density: 'spacious' }
        localStorage.setItem('casebook-v1', JSON.stringify(x))
      })
      await p.reload()
      await p.waitForTimeout(300)
      const saved = await p.evaluate(() => ({ ...document.documentElement.dataset, accent: JSON.parse(localStorage.getItem('casebook-v1')).state.appearance?.accent, css: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() }))
      check('appearance: a removed bezel or density falls back to the default', saved.bezel === 'rounded' && saved.density === 'comfortable', JSON.stringify(saved))
      check('appearance: an old colour theme becomes its accent', saved.accent === '#2463b8' && saved.css === '#2463b8', JSON.stringify(saved))
      // picking an accent from the colour grid in Settings
      await p.goto(U + '#/settings/appearance')
      await p.waitForTimeout(300)
      await p.locator('.color-grid .cg-swatch[title="Red"]').click()
      await p.waitForTimeout(200)
      const red = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())
      check('appearance: picking an accent in Settings applies it', red === '#d14545', red)
      check('appearance: no page errors', !p.errors.length, p.errors.join('; '))
      await p.context().close()
    }

    // 7. the Library remembers the view you were on
    {
      const p = await page(browser, {})
      const sel = () => p.locator('.chip-bar .fchip.sel').first().textContent()
      const tab = (name) => p.click(`.nav >> text=${name}`)
      await p.goto(U + '#/library')
      await p.click('.chip-bar >> text=People')
      await tab('Planner')
      await tab('Library')
      await p.waitForTimeout(200)
      check('library: back on the view you left (tab bar)', (await sel()).includes('People'), await sel())
      await p.reload()
      await p.waitForTimeout(400)
      await p.goto(U + '#/')
      await tab('Library')
      await p.waitForTimeout(200)
      check('library: still there after reopening the app', (await sel()).includes('People'), await sel())
      await p.click('.chip-bar >> text=All')
      await p.waitForTimeout(200)
      check('library: All stays selected (no bounce back)', (await sel()).includes('All'), await sel())
      await tab('Planner')
      await tab('Library')
      await p.waitForTimeout(200)
      check('library: and All is remembered too', (await sel()).includes('All'), await sel())
      check('library memory: no page errors', !p.errors.length, p.errors.join('; '))
      await p.context().close()
    }

    // 9. Goals: four tiles on screen at once (2×2) on the smallest phone; Routines opens from Goals
    {
      const p = await page(browser, { ...devices['iPhone SE'] })
      await p.goto(U + '#/goals')
      await p.waitForTimeout(300)
      const navTop = (await box(p, '.nav')).y
      const tiles = await p.locator('.goal-tile').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()))
      const inView = tiles.filter((t) => t.top >= 0 && t.bottom <= navTop)
      const cols = new Set(inView.map((t) => Math.round(t.left))).size
      check('goals: four tiles fully on screen, two across (iPhone SE)', inView.length >= 4 && cols === 2, `${inView.length} visible, ${cols} columns`)
      check('goals: no Routines tab in the tab bar', !(await p.locator('.nav >> text=Routines').count()))
      await p.click('.goals-head >> text=Routines')
      await p.waitForTimeout(200)
      check('goals: the Routines button opens Routines', p.url().includes('#/routines') && (await p.locator('h1').first().textContent()) === 'Routines')
      check('goals: no page errors', !p.errors.length, p.errors.join('; '))
      await p.context().close()
    }

    // 10. tasks: every task has a due date; those without a time are in the planner's all-day row
    {
      const p = await page(browser, {})
      const day = (n) => {
        const d = new Date()
        d.setDate(d.getDate() + n)
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      }
      const made = new Date(Date.now() - 3 * 86400000).toISOString()
      await p.evaluate((made) => {
        const x = JSON.parse(localStorage.getItem('casebook-v1'))
        // from before every task had a due date
        x.state.entities.push({ id: 'chk-undated', typeId: 'task', title: 'Undated task', tags: [], createdAt: made, updatedAt: made, space: 'local', fields: { done: false } })
        localStorage.setItem('casebook-v1', JSON.stringify(x))
      }, made)
      await p.reload()
      await p.waitForTimeout(400)
      check('tasks: Today lists the overdue task in To do', (await p.locator('.today .task-row', { hasText: 'Undated task' }).count()) === 1)
      await p.goto(U + '#/planner')
      await p.waitForTimeout(300)
      const row = p.locator('.all-day.on-screen')
      const undated = row.locator('.all-day-task', { hasText: 'Undated task' })
      check('tasks: an old task without a date is due the day it was made (overdue, on today)', (await undated.count()) === 1 && (await undated.getAttribute('class')).includes('overdue'))
      await undated.locator('input').click()
      await p.waitForTimeout(200)
      let st = await p.evaluate(() => JSON.parse(localStorage.getItem('casebook-v1')).state)
      check('tasks: ticked off from the all-day row', st.entities.find((e) => e.id === 'chk-undated')?.fields.done === true)
      check('tasks: the planner is just the calendar (no Plan tab)', !(await p.locator('.planner-seg').count()))

      await p.goto(U + '#/?d=' + day(2))
      await p.waitForTimeout(300)
      await p.click('.on-screen .all-day-add')
      await p.fill('.modal input[placeholder="What needs doing?"]', 'Day-after task')
      await p.click('.modal-foot .btn.primary')
      await p.waitForTimeout(200)
      st = await p.evaluate(() => JSON.parse(localStorage.getItem('casebook-v1')).state)
      const added = st.entities.find((e) => e.title === 'Day-after task')
      check('tasks: ＋ Task in the all-day row adds one due that day', added?.fields.due === day(2) && !added.fields.start && (await p.locator('.on-screen .all-day-task', { hasText: 'Day-after task' }).count()) === 1, JSON.stringify(added?.fields))

      const sam = st.entities.find((e) => e.title.startsWith('Sam'))
      await p.goto(U + '#/entities/' + sam.id)
      await p.waitForTimeout(300)
      await p.fill('.quick-add.stacked input', 'Linked, no date picked')
      await p.click('.quick-add.stacked >> text=Add task')
      await p.waitForTimeout(200)
      st = await p.evaluate(() => JSON.parse(localStorage.getItem('casebook-v1')).state)
      check('tasks: a linked task with no date picked is due today', st.entities.find((e) => e.title === 'Linked, no date picked')?.fields.due === day(0))
      check('tasks: no page errors', !p.errors.length, p.errors.join('; '))
      await p.context().close()
    }

    // 11. an event with several people shows each as their emoji or initials; four or more: two and +N
    {
      const p = await page(browser, {})
      await p.evaluate(() => {
        const x = JSON.parse(localStorage.getItem('casebook-v1'))
        const now = new Date().toISOString()
        const mk = (id, title, icon) => ({ id, typeId: 'person', title, ...(icon ? { icon } : {}), fields: {}, tags: [], createdAt: now, updatedAt: now, space: 'local' })
        x.state.entities.push(mk('pp1', 'Mia Chen'), mk('pp2', 'Dad', '🧔'), mk('pp3', 'Priya Patel'), mk('pp4', 'Leo Park'), mk('pp5', 'Ana'))
        const at = (h) => { const d = new Date(); d.setHours(h, 0, 0, 0); return d.toISOString() }
        const ev = (id, title, h, ids) => ({ id, title, start: at(h), end: at(h + 1), entityIds: ids, space: 'local' })
        x.state.events.push(ev('pp-two', 'Two people', 7, ['pp1', 'pp2']), ev('pp-three', 'Three people', 8, ['pp1', 'pp2', 'pp3']), ev('pp-five', 'Five people', 20, ['pp1', 'pp2', 'pp3', 'pp4', 'pp5']), ev('pp-one', 'One person', 21, ['pp1']))
        localStorage.setItem('casebook-v1', JSON.stringify(x))
      })
      await p.reload()
      await p.goto(U + '#/planner')
      await p.waitForTimeout(400)
      const badges = (title) => p.locator('.on-screen .event', { hasText: title }).locator('.people-stack i').allTextContents()
      const two = await badges('Two people')
      check('people: two people show as initials and their own emoji', two.join(' ') === 'MC 🧔', two.join(' '))
      check('people: three people all show', (await badges('Three people')).length === 3)
      const five = await badges('Five people')
      check('people: five people show the first two and +3', five.join(' ') === 'MC 🧔 +3', five.join(' '))
      check('people: one person keeps the plain look', !(await p.locator('.on-screen .event', { hasText: 'One person' }).locator('.people-stack').count()))
      check('people: no page errors', !p.errors.length, p.errors.join('; '))
      await p.context().close()
    }

    // 12. check-ins: a goal you log yourself counts a check-in kind; check-ins stay off the schedule
    {
      const ctx = await browser.newContext({ ...iPhone })
      const today = new Date().toLocaleDateString('sv')
      const made = new Date(Date.now() - 20 * 86400000).toISOString()
      await ctx.addInitScript(
        ([today, made]) => {
          if (localStorage.getItem('casebook-v1')) return
          const goal = { id: 'g1', typeId: 'goal', title: 'Drink water', fields: { source: 'manual', target: 8, unit: 'glasses', period: 'day', widget: 'progress', showOnDashboard: true }, tags: [], createdAt: made, updatedAt: made }
          const state = { entities: [goal], dashboardOrder: ['g1'], goalLogs: [{ id: 'l1', goalId: 'g1', date: today, value: 3, updatedAt: made }, { id: 'l2', goalId: 'g1', date: '2026-01-05', value: 8, note: 'hot day', updatedAt: made }] }
          localStorage.setItem('casebook-v1', JSON.stringify({ state, version: 1 }))
        },
        [today, made],
      )
      const p = await ctx.newPage()
      p.errors = []
      p.on('pageerror', (e) => p.errors.push(e.message))
      await p.goto(U)
      await p.waitForTimeout(400)
      const state = () => p.evaluate(() => JSON.parse(localStorage.getItem('casebook-v1')).state)
      let st = await state()
      const kind = st.eventKinds.find((k) => k.id === 'ck-g1')
      const goal = st.entities.find((e) => e.id === 'g1')
      check('check-ins: a manual goal gets a check-in kind of its own', kind?.checkin === true && goal.fields.source === 'kind' && goal.fields.kindId === 'ck-g1' && goal.fields.measure === 'amount')
      check('check-ins: old goal logs become check-ins, with tombstones', st.events.filter((e) => e.kind === 'ck-g1').length === 2 && !st.goalLogs.length && !!st.deleted['goalLogs:l1'])
      check('check-ins: Today tallies the day', (await p.locator('.checkin-row', { hasText: 'Drink water' }).textContent()).includes('3'))
      await p.locator('.checkin-row', { hasText: 'Drink water' }).locator('button').click()
      await p.waitForTimeout(200)
      check('check-ins: ＋1 on Today logs one', (await p.locator('.checkin-row', { hasText: 'Drink water' }).textContent()).includes('4'))
      await p.goto(U + '#/planner')
      await p.waitForTimeout(300)
      check('check-ins: never on the schedule', !(await p.locator('.on-screen .event', { hasText: 'Drink water' }).count()) && !(await p.locator('.on-screen .all-day-ev', { hasText: 'Drink water' }).count()))
      await p.goto(U + '#/goals')
      await p.waitForTimeout(300)
      const tile = p.locator('.goal-tile', { hasText: 'Drink water' })
      check('check-ins: the goal counts them', (await tile.locator('.gt-amount').textContent()).startsWith('4/8'), await tile.locator('.gt-amount').textContent())
      await tile.locator('.gt-log').click()
      await p.waitForTimeout(200)
      check('check-ins: the goal tile ＋1 logs a check-in', (await tile.locator('.gt-amount').textContent()).startsWith('5/8'))
      await p.goto(U + '#/entities/g1')
      await p.waitForTimeout(300)
      await p.locator('summary', { hasText: 'Check-in history' }).click()
      check('check-ins: the goal page lists them (with the old note)', (await p.locator('.log-list li').count()) === 4 && (await p.locator('.log-list').textContent()).includes('hot day'))
      st = await state()
      check('check-ins: no page errors', !p.errors.length, p.errors.join('; '))
      await ctx.close()
    }

    // 13. drag an event or task onto a day in the week strip to move it there
    {
      const p = await page(browser, {})
      await p.evaluate(() => {
        const x = JSON.parse(localStorage.getItem('casebook-v1'))
        const at = (h) => { const d = new Date(); d.setHours(h, 0, 0, 0); return d.toISOString() }
        const today = new Date().toLocaleDateString('sv')
        x.state.events.push({ id: 'drag-ev', title: 'Drag me', start: at(9), end: at(10), entityIds: [], space: 'local' }, { id: 'drag-ev2', title: 'Touch me', start: at(11), end: at(12), entityIds: [], space: 'local' })
        x.state.entities.push({ id: 'drag-task', typeId: 'task', title: 'Kick me', fields: { done: false, due: today }, tags: [], createdAt: at(8), updatedAt: at(8), space: 'local' })
        localStorage.setItem('casebook-v1', JSON.stringify(x))
      })
      await p.goto(U + '#/planner')
      await p.reload()
      await p.waitForTimeout(500)
      // another day in this week's strip
      const today = await p.evaluate(() => new Date().toLocaleDateString('sv'))
      const days = await p.locator('.week-strip .on-screen [data-day]').evaluateAll((els) => els.map((e) => e.dataset.day))
      const [target, target2] = days.filter((d) => d !== today)
      const centre = async (loc) => {
        const b = await loc.boundingBox()
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
      }
      const st = () => p.evaluate(() => JSON.parse(localStorage.getItem('casebook-v1')).state)
      // mouse: press, move onto the day, let go
      const ev = p.locator('.on-screen .event', { hasText: 'Drag me' })
      await ev.scrollIntoViewIfNeeded()
      let from = await centre(ev)
      let to = await centre(p.locator(`.week-strip .on-screen [data-day="${target}"]`))
      await p.mouse.move(from.x, from.y)
      await p.mouse.down()
      await p.mouse.move(from.x, from.y - 20, { steps: 3 })
      await p.mouse.move(to.x, to.y, { steps: 8 })
      const hint = await p.locator('.drop-hint').textContent().catch(() => '')
      const lit = await p.locator(`.week-strip .on-screen [data-day="${target}"].drop`).count()
      await p.mouse.up()
      await p.waitForTimeout(200)
      let moved = (await st()).events.find((e) => e.id === 'drag-ev')
      check('drag to a day: the day lights up with a hint', lit === 1 && /^Move to /.test(hint), hint)
      check('drag to a day: an event moves there at the same time', new Date(moved.start).toLocaleDateString('sv') === target && new Date(moved.start).getHours() === 9 && new Date(moved.end).getHours() === 10)
      // a task chip in the all-day row
      const chip = p.locator('.on-screen .all-day-task', { hasText: 'Kick me' }).locator('button')
      from = await centre(chip)
      await p.mouse.move(from.x, from.y)
      await p.mouse.down()
      await p.mouse.move(from.x + 10, from.y, { steps: 3 })
      await p.mouse.move(to.x, to.y, { steps: 8 })
      await p.mouse.up()
      await p.waitForTimeout(200)
      check('drag to a day: a task chip takes that due date', (await st()).entities.find((e) => e.id === 'drag-task')?.fields.due === target)
      // touch: long-press, then drag
      const ev2 = p.locator('.on-screen .event', { hasText: 'Touch me' })
      await ev2.scrollIntoViewIfNeeded()
      from = await centre(ev2)
      to = await centre(p.locator(`.week-strip .on-screen [data-day="${target2}"]`))
      const fire = (type, x, y, target) =>
        p.evaluate(([type, x, y, target]) => {
          const ev = new PointerEvent(type, { pointerId: 7, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, button: 0, isPrimary: true })
          ;(target ? document.elementFromPoint(x, y) : window).dispatchEvent(ev)
        }, [type, x, y, target])
      await fire('pointerdown', from.x, from.y, true)
      await p.waitForTimeout(450)
      for (let i = 1; i <= 6; i++) await fire('pointermove', from.x + ((to.x - from.x) * i) / 6, from.y + ((to.y - from.y) * i) / 6)
      await fire('pointerup', to.x, to.y)
      await p.waitForTimeout(200)
      moved = (await st()).events.find((e) => e.id === 'drag-ev2')
      check('drag to a day: long-press and drag works on touch', new Date(moved.start).toLocaleDateString('sv') === target2 && new Date(moved.start).getHours() === 11)
      // hold over the next-week edge: the strip turns; drop on a day there
      await p.goto(U + '#/planner')
      await p.waitForTimeout(300)
      await p.evaluate(() => {
        const x = JSON.parse(localStorage.getItem('casebook-v1'))
        const d = new Date(); d.setHours(13, 0, 0, 0)
        x.state.events.push({ id: 'drag-ev3', title: 'Next week me', start: d.toISOString(), end: new Date(d.getTime() + 3600000).toISOString(), entityIds: [], space: 'local' })
        localStorage.setItem('casebook-v1', JSON.stringify(x))
      })
      await p.reload()
      await p.waitForTimeout(400)
      const ev4 = p.locator('.on-screen .event', { hasText: 'Next week me' })
      await ev4.scrollIntoViewIfNeeded()
      from = await centre(ev4)
      await p.mouse.move(from.x, from.y)
      await p.mouse.down()
      await p.mouse.move(from.x, from.y - 20, { steps: 3 })
      const edge = await centre(p.locator('.strip-flip.next'))
      await p.mouse.move(edge.x, edge.y, { steps: 6 })
      await p.waitForTimeout(650)
      const shown = await p.locator('.week-strip .on-screen [data-day]').evaluateAll((els) => els.map((e) => e.dataset.day))
      const nextWeek = shown[2]
      check('drag to a day: holding at the edge turns to next week', !shown.includes(today) && nextWeek > today, shown.join(' '))
      to = await centre(p.locator(`.week-strip .on-screen [data-day="${nextWeek}"]`))
      await p.mouse.move(to.x, to.y, { steps: 6 })
      await p.mouse.up()
      await p.waitForTimeout(200)
      moved = (await st()).events.find((e) => e.id === 'drag-ev3')
      check('drag to a day: and drops on a day there', new Date(moved.start).toLocaleDateString('sv') === nextWeek && new Date(moved.start).getHours() === 13)
      check('drag to a day: the strip goes back to this week', (await p.locator(`.week-strip .on-screen [data-day="${today}"]`).count()) === 1)
      // a task ticked off today and since moved to a later day doesn't stay on today
      await p.evaluate(() => {
        const x = JSON.parse(localStorage.getItem('casebook-v1'))
        const later = new Date(Date.now() + 3 * 86400000).toLocaleDateString('sv')
        x.state.entities.push({ id: 'done-task', typeId: 'task', title: 'Done and moved', fields: { done: true, completedAt: new Date().toISOString(), due: later }, tags: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), space: 'local' })
        const yesterday = new Date(Date.now() - 86400000).toLocaleDateString('sv')
        x.state.entities.push({ id: 'done-late', typeId: 'task', title: 'Done late', fields: { done: true, completedAt: new Date().toISOString(), due: yesterday }, tags: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), space: 'local' })
        localStorage.setItem('casebook-v1', JSON.stringify(x))
      })
      await p.reload()
      await p.waitForTimeout(400)
      check('drag to a day: a ticked-off task moved to a later day leaves no copy on today', !(await p.locator('.on-screen .all-day-task', { hasText: 'Done and moved' }).count()))
      check('planner: a task finished today but due yesterday stays on yesterday', !(await p.locator('.on-screen .all-day-task', { hasText: 'Done late' }).count()))
      await p.goto(U + '#/')
      await p.waitForTimeout(300)
      check('drag to a day: nor in Today\'s To do', !(await p.locator('.today .task-row', { hasText: 'Done and moved' }).count()))
      check('today: but Today\'s To do lists what you finished today', (await p.locator('.today .task-row', { hasText: 'Done late' }).count()) === 1)
      check('drag to a day: no page errors', !p.errors.length, p.errors.join('; '))
      await p.context().close()
    }

    // 14. three or more overdue tasks roll up into one chip on today's row (tap to show, drag to move all)
    {
      const p = await page(browser, {})
      const today = await p.evaluate(() => new Date().toLocaleDateString('sv'))
      await p.evaluate(() => {
        const x = JSON.parse(localStorage.getItem('casebook-v1'))
        const ago = (n) => new Date(Date.now() - n * 86400000).toLocaleDateString('sv')
        // only these overdue: the demo's own open tasks move to today
        const today = new Date().toLocaleDateString('sv')
        for (const e of x.state.entities) if (e.typeId === 'task' && !e.fields.done && e.fields.due < today) e.fields.due = today
        for (let i = 1; i <= 4; i++)
          x.state.entities.push({ id: 'od' + i, typeId: 'task', title: 'Late ' + i, fields: { done: false, due: ago(i) }, tags: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), space: 'local' })
        localStorage.setItem('casebook-v1', JSON.stringify(x))
      })
      await p.goto(U + '#/planner')
      await p.reload()
      await p.waitForTimeout(400)
      const roll = p.locator('.on-screen .all-day-task.rollup')
      check('overdue: four overdue tasks show as one chip', (await roll.count()) === 1 && (await roll.textContent()).includes('4 overdue') && !(await p.locator('.on-screen .all-day-task', { hasText: 'Late 1' }).count()))
      await roll.click()
      await p.waitForTimeout(150)
      check('overdue: tapping it shows them', (await p.locator('.on-screen .all-day-task', { hasText: /^Late \d/ }).count()) === 4)
      await roll.click()
      await p.waitForTimeout(150)
      check('overdue: and tapping again hides them', !(await p.locator('.on-screen .all-day-task', { hasText: 'Late 1' }).count()))
      const days = await p.locator('.week-strip .on-screen [data-day]').evaluateAll((els) => els.map((e) => e.dataset.day))
      const target = days.find((d) => d !== today)
      const b1 = await roll.boundingBox()
      const b2 = await p.locator(`.week-strip .on-screen [data-day="${target}"]`).boundingBox()
      await p.mouse.move(b1.x + b1.width / 2, b1.y + b1.height / 2)
      await p.mouse.down()
      await p.mouse.move(b1.x + b1.width / 2 + 10, b1.y + b1.height / 2, { steps: 3 })
      await p.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2, { steps: 8 })
      const hint = await p.locator('.drop-hint').textContent().catch(() => '')
      await p.mouse.up()
      await p.waitForTimeout(200)
      const st = await p.evaluate(() => JSON.parse(localStorage.getItem('casebook-v1')).state)
      const dues = ['od1', 'od2', 'od3', 'od4'].map((id) => st.entities.find((e) => e.id === id).fields.due)
      check('overdue: dragging the chip moves them all', dues.every((d) => d === target) && /^Move 4 tasks to /.test(hint), hint + ' · ' + dues.join(' '))
      // two overdue: their own chips
      await p.evaluate(() => {
        const x = JSON.parse(localStorage.getItem('casebook-v1'))
        const ago = (n) => new Date(Date.now() - n * 86400000).toLocaleDateString('sv')
        for (const e of x.state.entities) if (e.id === 'od1' || e.id === 'od2') e.fields.due = ago(2)
        for (const e of x.state.entities) if (e.id === 'od3' || e.id === 'od4') e.fields.due = new Date(Date.now() + 9 * 86400000).toLocaleDateString('sv')
        localStorage.setItem('casebook-v1', JSON.stringify(x))
      })
      await p.reload()
      await p.waitForTimeout(400)
      check('overdue: two overdue stay as their own chips', !(await p.locator('.on-screen .all-day-task.rollup').count()) && (await p.locator('.on-screen .all-day-task', { hasText: /^Late [12]/ }).count()) === 2)
      check('overdue: no page errors', !p.errors.length, p.errors.join('; '))
      await p.context().close()
    }

    // 15. sync debrief: what another device changed, in a popup when you come back, a toast while you're here
    {
      const p = await page(browser, {})
      const change = (away) =>
        p.evaluate((away) => {
          const s = JSON.parse(localStorage.getItem('casebook-v1')).state
          const t = new Date(Date.now() + 1000).toISOString()
          const open = s.entities.find((e) => e.typeId === 'task' && !e.fields.done)
          const entities = s.entities.map((e) => (e.id === open.id ? { ...e, fields: { ...e.fields, done: true }, updatedAt: t } : e))
          entities.push({ id: 'remote-task-' + away, typeId: 'task', title: 'From the other phone', fields: { done: false, due: new Date().toLocaleDateString('sv') }, tags: [], createdAt: t, updatedAt: t, space: 'local' })
          entities.push({ id: 'remote-proj-' + away, typeId: 'project', title: 'Kitchen remodel', fields: {}, tags: [], createdAt: t, updatedAt: t, space: 'local' })
          const [first, second, ...rest] = s.events.filter((e) => !e.seriesId && !e.repeat)
          const events = [{ ...first, title: first.title + ' (moved)', updatedAt: t }, ...rest, { id: 'remote-ev-' + away, title: 'Dinner', start: t, end: t, entityIds: [], space: 'local', updatedAt: t }]
          const keep = s.events.filter((e) => e.seriesId || e.repeat)
          window.__casebookTest.remoteChange({ entities, events: [...keep, ...events] }, { away })
          return second.id
        }, away)
      await change(true)
      await p.waitForTimeout(300)
      const modal = p.locator('.modal', { hasText: 'While you were away' })
      const text = (await modal.count()) ? await modal.textContent() : ''
      check('debrief: coming back shows a popup', !!text)
      check('debrief: with tasks completed and added, events, and the new project', /1 task completed/.test(text) && /1 task added/.test(text) && /Events: 1 added · 1 changed · 1 removed/.test(text) && /1 new project/.test(text), text.replace(/\s+/g, ' ').slice(0, 300))
      await p.click('.modal >> text=Got it')
      await p.waitForTimeout(200)
      await change(false)
      await p.waitForTimeout(300)
      const toast = await p.locator('.debrief-toast').textContent().catch(() => '')
      check('debrief: while you\'re here it\'s a toast, not a popup', /Updated from Test space/.test(toast) && !(await p.locator('.modal', { hasText: 'While you were away' }).count()), toast)
      check('debrief: no page errors', !p.errors.length, p.errors.join('; '))
      await p.context().close()
    }

    // 16. three days side by side: the toggle, a pinch, and dragging an event into the next day's column
    {
      const p = await page(browser, {})
      const today = await p.evaluate(() => new Date().toLocaleDateString('sv'))
      await p.evaluate(() => {
        const x = JSON.parse(localStorage.getItem('casebook-v1'))
        const d = new Date(); d.setHours(10, 0, 0, 0)
        x.state.events.push({ id: 'three-ev', title: 'Slide me', start: d.toISOString(), end: new Date(d.getTime() + 3600000).toISOString(), entityIds: [], space: 'local' })
        localStorage.setItem('casebook-v1', JSON.stringify(x))
      })
      await p.goto(U + '#/planner?d=' + today)
      await p.reload()
      await p.waitForTimeout(400)
      await p.click('.days-toggle >> text=3 days')
      await p.waitForTimeout(300)
      const shown = () => p.locator('.grid.on-screen').evaluateAll((els) => els.map((e) => e.dataset.paneDay))
      let cols = await shown()
      check('3 days: the toggle shows three days side by side', cols.length === 3 && cols[0] === today, cols.join(' '))
      await p.reload()
      await p.waitForTimeout(400)
      check('3 days: and stays that way', (await shown()).length === 3)
      // drag into the next column
      const ev = p.locator('.on-screen .event', { hasText: 'Slide me' })
      await ev.scrollIntoViewIfNeeded()
      const b1 = await ev.boundingBox()
      const col2 = await p.locator(`.grid[data-pane-day="${cols[1]}"]`).boundingBox()
      await p.mouse.move(b1.x + b1.width / 2, b1.y + 10)
      await p.mouse.down()
      await p.mouse.move(b1.x + b1.width / 2, b1.y + 4, { steps: 3 })
      await p.mouse.move(col2.x + col2.width / 2, b1.y + 10, { steps: 10 })
      await p.mouse.up()
      await p.waitForTimeout(200)
      const moved = await p.evaluate(() => JSON.parse(localStorage.getItem('casebook-v1')).state.events.find((e) => e.id === 'three-ev'))
      check('3 days: an event dragged into the next column moves to that day, same time', new Date(moved.start).toLocaleDateString('sv') === cols[1] && new Date(moved.start).getHours() === 10, moved.start)
      // pinch: fingers apart shows one day, together shows three
      const pinch = (from, to) =>
        p.evaluate(([from, to]) => {
          const el = document.querySelector('.planner-body')
          const r = el.getBoundingClientRect()
          const y = r.top + 300
          const cx = r.left + r.width / 2
          const touches = (w) => [0, 1].map((i) => new Touch({ identifier: i, target: el, clientX: cx + (i ? w : -w) / 2, clientY: y }))
          el.dispatchEvent(new TouchEvent('touchstart', { touches: touches(from), changedTouches: touches(from), bubbles: true, cancelable: true }))
          for (let k = 1; k <= 5; k++) {
            const w = from + ((to - from) * k) / 5
            el.dispatchEvent(new TouchEvent('touchmove', { touches: touches(w), changedTouches: touches(w), bubbles: true, cancelable: true }))
          }
          el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: touches(to), bubbles: true, cancelable: true }))
        }, [from, to])
      await pinch(80, 200)
      await p.waitForTimeout(300)
      check('3 days: pinching apart shows one day', (await shown()).length === 1)
      await pinch(200, 60)
      await p.waitForTimeout(300)
      check('3 days: pinching together shows three again', (await shown()).length === 3)
      await p.click('.days-toggle >> text=Day')
      check('3 days: no page errors', !p.errors.length, p.errors.join('; '))
      await p.context().close()
    }

    // 17. swiping: the timeline follows the finger and glides to the next day; the week strip to the next week
    {
      const p = await page(browser, {})
      const today = await p.evaluate(() => new Date().toLocaleDateString('sv'))
      const plus = (n) => p.evaluate((n) => new Date(Date.now() + n * 86400000).toLocaleDateString('sv'), n)
      await p.goto(U + '#/planner?d=' + today)
      await p.waitForTimeout(400)
      const dayNow = () => p.evaluate(() => new URLSearchParams(location.hash.split('?')[1]).get('d'))
      // a one-finger swipe on an element, dx/dy over `ms` milliseconds; returns the track's offset mid-swipe
      const swipe = (sel, dx, dy, ms) =>
        p.evaluate(async ([sel, dx, dy, ms]) => {
          const el = document.querySelector(sel)
          const r = el.getBoundingClientRect()
          const x0 = r.left + r.width / 2
          const y0 = r.top + Math.min(r.height / 2, 120)
          const t = (x, y) => [new Touch({ identifier: 1, target: el, clientX: x, clientY: y })]
          const fire = (type, x, y) => el.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : t(x, y), changedTouches: t(x, y), bubbles: true, cancelable: true }))
          fire('touchstart', x0, y0)
          let mid = ''
          for (let k = 1; k <= 8; k++) {
            await new Promise((res) => setTimeout(res, ms / 8))
            fire('touchmove', x0 + (dx * k) / 8, y0 + (dy * k) / 8)
            if (k === 6) {
              await new Promise((res) => setTimeout(res, 30))
              mid = document.querySelector('.timeline .pane-track')?.style.transform ?? ''
            }
          }
          fire('touchend', x0 + dx, y0 + dy)
          return mid
        }, [sel, dx, dy, ms])
      const mid = await swipe('.timeline-scroll', -220, 4, 160)
      await p.waitForTimeout(450)
      check('swipe: the timeline follows the finger', /[-+] -?1\d\dpx/.test(mid), mid)
      check('swipe: a long swipe left glides to the next day', (await dayNow()) === (await plus(1)))
      await swipe('.timeline-scroll', -40, 0, 400)
      await p.waitForTimeout(450)
      check('swipe: a short, slow one slides back', (await dayNow()) === (await plus(1)))
      await swipe('.timeline-scroll', 10, 200, 200)
      await p.waitForTimeout(450)
      check('swipe: scrolling up and down doesn\'t change the day', (await dayNow()) === (await plus(1)))
      await swipe('.timeline-scroll', 220, 0, 160)
      await p.waitForTimeout(450)
      check('swipe: right goes back a day', (await dayNow()) === today)
      // a trackpad's sideways scroll
      await p.locator('.timeline-scroll').hover()
      for (let i = 0; i < 6; i++) await p.mouse.wheel(40, 0)
      await p.waitForTimeout(500)
      check('swipe: a sideways trackpad scroll moves a day', (await dayNow()) === (await plus(1)), await dayNow())
      // the week strip: a week at a time
      await swipe('.week-strip', -250, 0, 160)
      await p.waitForTimeout(450)
      check('swipe: the week strip glides to the next week', (await dayNow()) === (await plus(8)), await dayNow())
      // frame by frame through a swipe: never the old day back in place once the glide has gone (the jitter)
      await p.goto(U + '#/planner?d=' + today)
      await p.waitForTimeout(400)
      const frames = await p.evaluate(async () => {
        const log = []
        let on = true
        const tick = () => {
          const t = document.querySelector('.timeline .pane-track')
          const m = new DOMMatrix(getComputedStyle(t).transform)
          log.push([document.querySelector('.grid.on-screen')?.dataset.paneDay, Math.round(m.m41), document.querySelector('.timeline .pane-vp').getBoundingClientRect().width])
          if (on) requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
        const el = document.querySelector('.timeline-scroll')
        const r = el.getBoundingClientRect()
        const x0 = r.left + r.width / 2, y0 = r.top + 100
        const tt = (x) => [new Touch({ identifier: 1, target: el, clientX: x, clientY: y0 })]
        el.dispatchEvent(new TouchEvent('touchstart', { touches: tt(x0), changedTouches: tt(x0), bubbles: true, cancelable: true }))
        for (let k = 1; k <= 8; k++) {
          await new Promise((res) => setTimeout(res, 20))
          el.dispatchEvent(new TouchEvent('touchmove', { touches: tt(x0 - 25 * k), changedTouches: tt(x0 - 25 * k), bubbles: true, cancelable: true }))
        }
        el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: tt(x0 - 200), bubbles: true, cancelable: true }))
        await new Promise((res) => setTimeout(res, 600))
        on = false
        return log
      })
      const first = frames[0][0]
      // the old day drawn at rest (offset back to one screen) after the swipe started moving: a jitter frame
      const moving = frames.findIndex(([, x], i) => i > 0 && x !== frames[0][1])
      const jitter = frames.slice(moving).filter(([d, x, w]) => d === first && Math.abs(x - frames[0][1]) < 2 && w > 0)
      check('swipe: settling draws no frame of the old day (no jitter)', moving > 0 && !jitter.length && frames.at(-1)[0] !== first, `${jitter.length} bad of ${frames.length}`)
      // the all-day row: a busy day just off screen doesn't jolt the timeline when the days settle; a busier
      // day coming into view grows the row smoothly
      await p.evaluate(() => {
        const x = JSON.parse(localStorage.getItem('casebook-v1'))
        const plus = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString('sv')
        const mk = (id, due) => ({ id, typeId: 'task', title: 'Busy ' + id, fields: { done: false, due }, tags: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), space: 'local' })
        for (let i = 0; i < 4; i++) x.state.entities.push(mk('b1-' + i, plus(1)))
        for (let i = 0; i < 12; i++) x.state.entities.push(mk('b2-' + i, plus(2)))
        localStorage.setItem('casebook-v1', JSON.stringify(x))
      })
      await p.goto(U + '#/planner?d=' + today)
      await p.reload()
      await p.waitForTimeout(500)
      const tops = await p.evaluate(async () => {
        const log = []
        let on = true
        const tick = () => {
          log.push(document.querySelector('.timeline-scroll').getBoundingClientRect().top)
          if (on) requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
        const el = document.querySelector('.timeline-scroll')
        const r = el.getBoundingClientRect()
        const x0 = r.left + r.width / 2, y0 = r.top + 100
        const tt = (x) => [new Touch({ identifier: 1, target: el, clientX: x, clientY: y0 })]
        el.dispatchEvent(new TouchEvent('touchstart', { touches: tt(x0), changedTouches: tt(x0), bubbles: true, cancelable: true }))
        for (let k = 1; k <= 8; k++) {
          await new Promise((res) => setTimeout(res, 20))
          el.dispatchEvent(new TouchEvent('touchmove', { touches: tt(x0 - 25 * k), changedTouches: tt(x0 - 25 * k), bubbles: true, cancelable: true }))
        }
        el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: tt(x0 - 200), bubbles: true, cancelable: true }))
        await new Promise((res) => setTimeout(res, 800))
        on = false
        return log
      })
      const jumps = tops.slice(1).map((t, i) => Math.round(t - tops[i])).filter((d) => Math.abs(d) > 12)
      check('swipe: the all-day row\'s height glides, the timeline never jumps', !jumps.length && tops.at(-1) > tops[0], `jumps ${jumps.join(',')} · ${Math.round(tops[0])} → ${Math.round(tops.at(-1))}`)
      // three days: a swipe of about one column moves one day, not three
      await p.click('.days-toggle >> text=3 days')
      await p.waitForTimeout(300)
      const before = await dayNow()
      const colW = (await p.locator('.timeline .pane-vp').boundingBox()).width / 3
      await swipe('.timeline-scroll', -colW * 1.1, 0, 200)
      await p.waitForTimeout(450)
      const after = await dayNow()
      check('swipe: with three days, a column\'s swipe moves one day', (Date.parse(after) - Date.parse(before)) / 86400000 === 1, `${before} → ${after}`)
      await swipe('.timeline-scroll', colW * 2.1, 0, 220)
      await p.waitForTimeout(450)
      check('swipe: and two columns back moves two days', (Date.parse(after) - Date.parse(await dayNow())) / 86400000 === 2, await dayNow())
      await p.click('.days-toggle >> text=Day')
      check('swipe: no page errors', !p.errors.length, p.errors.join('; '))
      await p.context().close()
    }

    // 18. hold a dragged event at the timeline's edge: the days turn under it; drop it on another day at a time
    {
      const p = await page(browser, {})
      const today = await p.evaluate(() => new Date().toLocaleDateString('sv'))
      await p.evaluate(() => {
        const x = JSON.parse(localStorage.getItem('casebook-v1'))
        const d = new Date(); d.setHours(10, 0, 0, 0)
        x.state.events.push({ id: 'edge-ev', title: 'Edge me', start: d.toISOString(), end: new Date(d.getTime() + 3600000).toISOString(), entityIds: [], space: 'local' })
        localStorage.setItem('casebook-v1', JSON.stringify(x))
      })
      await p.goto(U + '#/planner?d=' + today)
      await p.reload()
      await p.waitForTimeout(400)
      const ev = p.locator('.on-screen .event', { hasText: 'Edge me' })
      await ev.scrollIntoViewIfNeeded()
      const b1 = await ev.boundingBox()
      const vp = await p.locator('.timeline .pane-vp').boundingBox()
      await p.mouse.move(b1.x + 30, b1.y + 10)
      await p.mouse.down()
      await p.mouse.move(b1.x + 30, b1.y + 4, { steps: 3 })
      await p.mouse.move(vp.x + vp.width - 8, b1.y + 10, { steps: 8 })
      const glow = await p.locator('.timeline-card.edge-next').count()
      // held still: two turns (after 0.45 s, then 0.7 s later)
      await p.waitForTimeout(1500)
      const shownDay = await p.evaluate(() => new URLSearchParams(location.hash.split('?')[1]).get('d'))
      await p.mouse.move(vp.x + vp.width / 2, b1.y + 10, { steps: 6 })
      await p.mouse.up()
      await p.waitForTimeout(300)
      const moved = await p.evaluate(() => JSON.parse(localStorage.getItem('casebook-v1')).state.events.find((e) => e.id === 'edge-ev'))
      const two = await p.evaluate(() => new Date(Date.now() + 2 * 86400000).toLocaleDateString('sv'))
      check('edge: the edge glows while it waits to turn', glow === 1)
      check('edge: holding there turns the days, one at a time', shownDay === two, shownDay)
      check('edge: and the event lands on that day at the time you drop it', new Date(moved.start).toLocaleDateString('sv') === two && new Date(moved.start).getHours() === 10, moved.start)
      check('edge: no page errors', !p.errors.length, p.errors.join('; '))
      await p.context().close()
    }

    // 19. colours: every hue in five shades, any colour by hex, and the default
    {
      const p = await page(browser, {})
      const st0 = await p.evaluate(() => JSON.parse(localStorage.getItem('casebook-v1')).state)
      const sam = st0.entities.find((e) => e.title.startsWith('Sam'))
      await p.goto(U + '#/entities/' + sam.id)
      await p.waitForTimeout(300)
      await p.click('.icon-pick')
      await p.waitForTimeout(200)
      const colorOf = () => p.evaluate((id) => JSON.parse(localStorage.getItem('casebook-v1')).state.entities.find((e) => e.id === id).color, sam.id)
      check('colors: 12 hues in 5 shades', (await p.locator('.color-grid .cg-swatch').count()) === 60)
      await p.click('.color-grid [aria-label="Blue, darkest"]')
      await p.waitForTimeout(100)
      const dark = await colorOf()
      check('colors: a shade picks that shade', /^#[0-9a-f]{6}$/.test(dark) && dark !== '#2f7dd1', dark)
      await p.fill('.hex-input', '#3a7bd5')
      await p.waitForTimeout(100)
      check('colors: any colour typed as hex', (await colorOf()) === '#3a7bd5')
      await p.fill('.hex-input', 'f0a')
      await p.waitForTimeout(100)
      check('colors: short hex works too', (await colorOf()) === '#ff00aa')
      await p.click('.color-default')
      await p.waitForTimeout(100)
      check('colors: the default swatch goes back to the type\'s colour', !(await colorOf()))
      check('colors: no page errors', !p.errors.length, p.errors.join('; '))
      await p.context().close()
    }

    // 20. reaching out: Call / Text / Email from a person's page asks on return, and a yes logs it with them
    {
      const p = await page(browser, {})
      const st0 = await p.evaluate(() => JSON.parse(localStorage.getItem('casebook-v1')).state)
      const sam = st0.entities.find((e) => e.title.startsWith('Sam'))
      await p.goto(U + '#/entities/' + sam.id)
      await p.waitForTimeout(300)
      const away = () => p.evaluate(() => (window.dispatchEvent(new Event('blur')), window.dispatchEvent(new Event('focus'))))
      const reachEvents = () => p.evaluate((id) => JSON.parse(localStorage.getItem('casebook-v1')).state.events.filter((e) => e.kind === 'kind-reachout' && e.entityIds.includes(id)), sam.id)
      await p.locator('.reach a', { hasText: 'Call' }).click()
      await away()
      await p.waitForTimeout(300)
      check('reach out: coming back from a call asks whether you reached them', (await p.locator('.modal', { hasText: 'Did you reach Sam?' }).count()) === 1)
      await p.fill('.modal input', 'Job interviews')
      await p.click('.modal >> text=We talked')
      await p.waitForTimeout(200)
      let evs = await reachEvents()
      check('reach out: "We talked" logs it with them', evs.length === 1 && evs[0].title === '📞 Called Sam' && evs[0].description === 'Job interviews' && evs[0].fields.channel === 'Call', JSON.stringify(evs[0]?.title))
      check('reach out: on their timeline', (await p.locator('.timeline-list', { hasText: 'Called Sam' }).count()) >= 1)
      await p.locator('.reach a', { hasText: 'Text' }).click()
      await away()
      await p.waitForTimeout(300)
      await p.click('.modal >> text=No')
      await p.waitForTimeout(200)
      check('reach out: "No" logs nothing', (await reachEvents()).length === 1)
      // the phone closed the app meanwhile: asked when it opens again
      await p.locator('.reach a', { hasText: 'Text' }).click()
      await p.reload()
      await p.waitForTimeout(1000)
      check('reach out: asked again after the app was closed', (await p.locator('.modal', { hasText: 'Did you text Sam?' }).count()) === 1)
      await p.click('.modal >> text=Yes, I texted')
      await p.waitForTimeout(200)
      evs = await reachEvents()
      check('reach out: a text logged', evs.some((e) => e.title === '💬 Texted Sam'))
      await p.goto(U + '#/library?chip=type:person&q=Sam')
      await p.waitForTimeout(300)
      check('reach out: no page errors', !p.errors.length, p.errors.join('; '))
      await p.context().close()
    }

    // 21. a task's assignee (a person) shows on it and filters it; the Library finds events only when asked
    {
      const p = await page(browser, {})
      const state = () => p.evaluate(() => JSON.parse(localStorage.getItem('casebook-v1')).state)
      let st = await state()
      const sam = st.entities.find((e) => e.title.startsWith('Sam'))
      const task = st.entities.find((e) => e.typeId === 'task' && e.title === 'Groceries')
      await p.goto(U + '#/entities/' + task.id)
      await p.waitForTimeout(300)
      await p.click('.card h3 >> text=Edit')
      await p.locator('.field-row', { hasText: 'Assignee' }).locator('select').selectOption(sam.id)
      await p.waitForTimeout(150)
      st = await state()
      check('assignee: set on the task page', st.entities.find((e) => e.id === task.id).fields.assignee === sam.id)
      await p.goto(U + '#/')
      await p.waitForTimeout(300)
      check('assignee: their face on the task row', (await p.locator('.task-row', { hasText: 'Groceries' }).locator('.people-stack.assignee').getAttribute('title')) === sam.title)
      // filter: Assignee is Sam
      const f = { types: ['task'], conditions: [{ id: 'c1', field: 'assignee', op: 'is', value: sam.id }], match: 'all', linkedTo: [] }
      await p.goto(U + '#/library?chip=all&f=' + encodeURIComponent(JSON.stringify(f)))
      await p.waitForTimeout(300)
      const titles = await p.locator('.result-list .result-title').allTextContents()
      check('assignee: the Library filters by it', titles.length === 1 && titles[0].includes('Groceries'), titles.join(' | '))
      check('assignee: the filter reads as words', (await p.locator('.library').textContent()).includes('Assignee is Sam'))
      // events: not in All, found under the Events chip or by picking them in a filter
      await p.goto(U + '#/library?chip=all&q=Coffee')
      await p.waitForTimeout(300)
      check('events: not in All by default', (await p.locator('.result-list.events').count()) === 0)
      await p.goto(U + '#/library?chip=type:_events&q=Coffee')
      await p.waitForTimeout(300)
      const evTitles = await p.locator('.result-list.events .result-title').allTextContents()
      check('events: the Events chip finds them', evTitles.some((t) => t.includes('Coffee with Sam')), evTitles.join(' | '))
      await p.goto(U + '#/library?chip=type:_events&q=Blue Door')
      await p.waitForTimeout(300)
      check('events: search reaches the place', (await p.locator('.result-list.events .result-title').allTextContents()).some((t) => t.includes('Coffee with Sam')))
      await p.locator('.result-list.events .result', { hasText: 'Coffee with Sam' }).click()
      await p.waitForTimeout(300)
      check('events: tapping one opens it', (await p.locator('.modal', { hasText: 'Edit event' }).count()) === 1)
      await p.keyboard.press('Escape')
      const g = { types: ['task', '_events'], conditions: [], match: 'all', linkedTo: [] }
      await p.goto(U + '#/library?chip=all&f=' + encodeURIComponent(JSON.stringify(g)))
      await p.waitForTimeout(300)
      check('events: mixed with records, under their own heading', (await p.locator('.result-section').count()) === 1 && (await p.locator('.result-list.events .result').count()) >= 5)
      const h = { types: ['_events'], conditions: [], match: 'all', linkedTo: [sam.id] }
      await p.goto(U + '#/library?chip=all&f=' + encodeURIComponent(JSON.stringify(h)))
      await p.waitForTimeout(300)
      const withSam = await p.locator('.result-list.events .result-title').allTextContents()
      check('events: linked to Sam', withSam.length >= 2 && withSam.every((t) => /Sam/.test(t)), withSam.join(' | '))
      check('events: a chip for every type', (await p.locator('.chip-bar .fchip').allTextContents()).join(' ').includes('Tasks'))
      check('assignee/events: no page errors', !p.errors.length, p.errors.join('; '))
      await p.context().close()
    }

    // 22. a routine's Scheduling step: plan events, tasks and notes from the planner's menu; it lists them
    {
      const p = await page(browser, {})
      const today = await p.evaluate(() => {
        const d = new Date()
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      })
      await p.evaluate((today) => {
        const x = JSON.parse(localStorage.getItem('casebook-v1'))
        x.state.routines = [
          {
            id: 'r1', name: 'Week ahead', icon: '🗓', color: '#2f7dd1', first: today, repeat: { every: 'week', interval: 1, time: '09:00' },
            steps: [{ id: 's1', kind: 'schedule', title: 'Scheduling', kinds: ['kind-together'] }],
          },
        ]
        localStorage.setItem('casebook-v1', JSON.stringify(x))
      }, today)
      await p.goto(U + '#/routines/r1?period=' + today)
      await p.reload()
      await p.waitForTimeout(400)
      const state = () => p.evaluate(() => JSON.parse(localStorage.getItem('casebook-v1')).state)
      await p.click('text=Plan something')
      const opts = await p.locator('.add-options .menu-item').allTextContents()
      check('scheduling: the planner\'s choices, only the step\'s kinds', opts.some((t) => t.includes('Task for the day')) && opts.some((t) => t.includes('Time together')) && !opts.some((t) => t.includes('Workout')), opts.join(' | '))
      await p.locator('.add-options .menu-item', { hasText: 'Time together' }).click()
      await p.waitForTimeout(200)
      await p.fill('.modal input[placeholder="What\'s happening?"]', 'Dinner with Sam')
      await p.click('.modal >> text=Save')
      await p.waitForTimeout(300)
      await p.click('text=Plan something')
      await p.locator('.add-options .menu-item', { hasText: 'Task for the day' }).click()
      await p.waitForTimeout(200)
      await p.fill('.modal input[placeholder="What needs doing?"]', 'Groceries for the week')
      await p.click('.modal >> text=Save')
      await p.waitForTimeout(300)
      const rows = await p.locator('.planned-list .planned-title').allTextContents()
      check('scheduling: lists what was planned', rows.length === 2 && rows.includes('Dinner with Sam') && rows.includes('Groceries for the week'), rows.join(' | '))
      const st = await state()
      const sess = st.sessions.find((x) => x.routineId === 'r1')
      const dinner = st.events.find((e) => e.title === 'Dinner with Sam')
      check('scheduling: the event has the kind and starts tomorrow at 10', dinner?.kind === 'kind-together' && new Date(dinner.start).getHours() === 10 && new Date(dinner.start).getDate() !== new Date().getDate())
      check('scheduling: the session remembers them (for Last time)', sess.created.length === 2 && sess.answers.s1.created.length === 2)
      await p.locator('.planned', { hasText: 'Dinner with Sam' }).click()
      await p.waitForTimeout(200)
      check('scheduling: tapping one opens it', (await p.locator('.modal', { hasText: 'Edit event' }).count()) === 1)
      await p.keyboard.press('Escape')
      // the planner's own menu still offers the same
      await p.goto(U + '#/planner')
      await p.waitForTimeout(400)
      check('scheduling: no page errors', !p.errors.length, p.errors.join('; '))
      await p.context().close()
    }

    // 23. tapping a tag opens its collection: the Library with everything reset but "Tagged includes" it
    {
      const p = await page(browser, {})
      const st = await p.evaluate(() => JSON.parse(localStorage.getItem('casebook-v1')).state)
      const tag = st.tags.find((t) => t.name === 'Close friend') ?? st.tags[0]
      const tagged = st.entities.filter((e) => !e.archived && Object.values(e.fields).some((v) => Array.isArray(v) && v.includes(tag.id)))
      // leave the Library somewhere else first: a type chip, a search and a condition
      const f = { types: ['project'], conditions: [{ id: 'x', field: '_title', op: 'contains', value: 'web' }], match: 'all', linkedTo: [] }
      await p.goto(U + '#/library?chip=type:project&q=web&f=' + encodeURIComponent(JSON.stringify(f)))
      await p.waitForTimeout(300)
      const sam = st.entities.find((e) => e.title.startsWith('Sam'))
      await p.goto(U + '#/entities/' + sam.id)
      await p.waitForTimeout(300)
      await p.locator('.fields .tag-chip', { hasText: tag.name }).first().click()
      await p.waitForTimeout(400)
      const url = decodeURIComponent(p.url())
      check('tags: tapping one opens the Library', url.includes('#/library') && url.includes('chip=all') && !url.includes('q='), url)
      const titles = await p.locator('.result-list:not(.events) .result-title').allTextContents()
      check('tags: it lists everything with the tag, nothing else', titles.length === tagged.length && tagged.every((e) => titles.some((t) => t.includes(e.title))), `${titles.length} vs ${tagged.length}`)
      check('tags: the filter reads as the tag', (await p.locator('.library').textContent()).includes('Tagged includes ' + tag.name))
      // a tag inside a Library row opens its collection too, not the row
      await p.locator('.result .tag-chip', { hasText: tag.name }).first().click()
      await p.waitForTimeout(300)
      check('tags: a tag in a row opens the collection, not the record', p.url().includes('#/library'))
      check('tags: no page errors', !p.errors.length, p.errors.join('; '))
      await p.context().close()
    }

    // 8. notes: old-style notes and day notes become Note records; add, edit, see them on the planner
    {
      const ctx = await browser.newContext({ ...iPhone })
      const today = new Date().toLocaleDateString('sv') // yyyy-MM-dd
      const at = new Date(Date.now() - 3 * 86400000).toISOString()
      await ctx.addInitScript(
        ([today, at]) => {
          if (localStorage.getItem('casebook-v1')) return
          const person = { id: 'p1', typeId: 'person', title: 'Ada', fields: {}, tags: [], createdAt: at, updatedAt: at }
          const state = {
            entities: [person],
            links: [],
            notes: [{ id: 'n1', entityId: 'p1', text: 'Likes tea', createdAt: at, updatedAt: at, pinned: true }],
            dayNotes: { [today]: { text: 'Call Ada', updatedAt: at } },
          }
          localStorage.setItem('casebook-v1', JSON.stringify({ state, version: 1 }))
        },
        [today, at],
      )
      const p = await ctx.newPage()
      p.errors = []
      p.on('pageerror', (e) => p.errors.push(e.message))
      await p.goto(U)
      await p.waitForTimeout(400)
      const state = () => p.evaluate(() => JSON.parse(localStorage.getItem('casebook-v1')).state)
      let st = await state()
      const n1 = st.entities.find((e) => e.id === 'n1')
      const plan = st.entities.find((e) => e.id === 'daynote-' + today)
      check('notes: an old note becomes a pinned Note record linked to its person', n1?.typeId === 'note' && n1.title === 'Likes tea' && n1.fields.pinned === true && st.links.some((l) => l.a === 'n1' && l.b === 'p1'))
      check('notes: an old day note becomes a Note on that day, tagged Plan', plan?.title === 'Call Ada' && plan.fields.tags?.includes('tag-plan') && st.tags.some((t) => t.id === 'tag-plan'))
      check('notes: the old records are gone, with tombstones for other devices', !st.notes.length && !Object.keys(st.dayNotes).length && !!st.deleted['notes:n1'] && !!st.deleted['dayNotes:' + today])

      await p.goto(U + '#/entities/p1')
      await p.waitForTimeout(300)
      check('notes: shown on the case file', (await p.locator('.notes li').first().textContent()).includes('Likes tea'))
      await p.locator('.notes li').first().locator('text=Edit').click()
      await p.fill('.note-edit textarea', 'Likes green tea')
      await p.click('.note-edit >> text=Save')
      await p.waitForTimeout(200)
      st = await state()
      check('notes: edited in place', st.entities.find((e) => e.id === 'n1')?.title === 'Likes green tea')
      await p.fill('.note-form textarea', 'Ask about the trip')
      await p.click('.note-form >> text=Add note')
      await p.waitForTimeout(200)
      st = await state()
      const added = st.entities.find((e) => e.title === 'Ask about the trip')
      check('notes: a new note is linked to the record', added?.typeId === 'note' && st.links.some((l) => (l.a === added.id && l.b === 'p1') || (l.b === added.id && l.a === 'p1')))
      check('notes: the timeline shows them', (await p.locator('.tl-note').count()) >= 2)

      await p.goto(U + '#/')
      await p.waitForTimeout(300)
      check('notes: Today lists today\'s notes', (await p.locator('.today .notes li').count()) === 2)
      await p.fill('.capture textarea', 'Captured on Today')
      await p.keyboard.press('Enter')
      await p.waitForTimeout(200)
      st = await state()
      check('notes: Enter in Today\'s capture box adds a note', st.entities.some((e) => e.typeId === 'note' && e.title === 'Captured on Today'))
      await p.click('.capture-mode >> text=Task')
      await p.fill('.capture textarea', 'Captured task')
      await p.keyboard.press('Enter')
      await p.waitForTimeout(200)
      st = await state()
      check('notes: and as a task, due today', st.entities.find((e) => e.title === 'Captured task')?.fields.due === today)
      await p.goto(U + '#/planner')
      await p.waitForTimeout(300)
      const marks = await p.locator('.on-screen .note-mark').allTextContents()
      check('notes: today\'s notes are on the planner timeline', marks.some((m) => m.includes('Call Ada')) && marks.some((m) => m.includes('Ask about the trip')), marks.join(' | '))
      await p.locator('.on-screen .note-mark', { hasText: 'Call Ada' }).click()
      await p.locator('.modal >> text=Edit').click()
      await p.fill('.modal .note-edit textarea', 'Call Ada tonight')
      await p.click('.modal .note-edit >> text=Save')
      await p.waitForTimeout(200)
      st = await state()
      check('notes: edited from the timeline', st.entities.find((e) => e.id === 'daynote-' + today)?.title === 'Call Ada tonight')
      check('notes: no page errors', !p.errors.length, p.errors.join('; '))
      await ctx.close()
    }

    await browser.close()
  } finally {
    server.kill()
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll phone checks passed')
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
