# Casebook

A hybrid **day planner + goal tracker + personal CRM**, inspired by the missionary "Area Book" app:
a specialised day planner that keeps a running case file on the people (and projects, goals…) in your life.

## Screens

| Screen | What it does |
| --- | --- |
| **Today** (`/`) | The home screen, always about now (not the day picked in the Planner): one capture box (Enter adds a note, or a task due today), *To do* (due today and overdue), today's check-ins with ＋1, *Did these happen?*, *Coming up* (birthdays, special days and deadlines in the next 30 days) and today's notes. Routines that are due show on top. Old links to `/?d=…` or `/?event=…` (calendar entries) open the Planner. |
| **Planner** (`/planner`) | The calendar: week strip (or month) and the timeline, one day or three side by side (the *Day / 3 days* toggle, or pinch sideways: fingers together for three, apart for one; remembered on each device; tap a day's name to see it alone); swipe sideways (or scroll sideways on a trackpad) and the days follow your finger and glide on to the nearest day (with three days, by one, two or three, so any day can be first), the neighbouring days already drawn, and the all-day row's height glides to fit the days in view; the week strip swipes a week at a time the same way; while dragging an event, hold it at the timeline's left or right edge and the days turn under it, one at a time, so you can drop it on another day at the time you want of events **and time-blocked tasks**; tasks due that day (done or not) and ＋ Task in the all-day row (today's also holds open overdue tasks; three or more roll up into one *⚠ N overdue* chip: tap to show them, drag it onto a day to move them all), notes as 📝 markers. Tap an empty slot to add an event, a task or a note at that time. Drag to move (long-press on touch, click-drag with a mouse), drag the bottom edge to resize; snaps to 15 min. Drag an event, a task or an all-day chip onto a day in the week strip or month grid to move it there at the same time of day (a task takes that due date; a repeating event asks this one or the following); hold it over the strip's ‹ › edges to turn to the previous or next week (or month). |
| **Goals** (`/goals`) | Dashboard of compact goal tiles, two across on a phone so four fit on screen (progress ring, streak, or bar chart, with the numbers and a one-tap check-in for manual goals; other amounts and the full widget are on the goal's page). Drag to reorder. The **🧭 Routines** button (with a count of routines due) opens Routines. |
| **Library** (`/library`) | Everything you track, organized by **views**: a built-in one per type (*People*, *Projects*, *Tasks*, *Goals*, *Notes*, your own types) and *🗓 Events*, plus your saved views, shown as small chips under the search (toggle each chip's visibility, reorder in the filter menu). Built-in views can be hidden but not deleted. Search names, fields and notes; events are searchable too (title, place, notes, kind) but only when you pick them (the *Events* chip, or Events among a filter's types): *All* and *Everything* leave them out, since there are so many. Tapping an event opens it; the funnel opens the filter (and, below a divider, the list of views); it builds a filter (types, field conditions, *last event together*, linked to…, sort) that you can save as a view with its own emoji and color. The Library remembers the view you were on (and an unsaved filter) on each device, so coming back from the tab bar or another screen returns to it. Views also appear as chips when adding people to an event or task, so you can add e.g. everyone in "Friends & family" in a few taps. **Select** (or long-press / right-click a row) to multi-select: All / None, then *Bulk actions* opens a menu: *Add tags…* / *Remove tags…* (each record uses its type's Tags field; types without one can get one on the way), *Edit a field…* sets one field on every selected record that has it (tags can be added, removed or replaced), or *Delete…*. A confirmation says how many records change, how many lose a value they had, and how many are skipped because their type lacks the field. |
| **Routines** (`/routines`, from Goals) | Planning on a rhythm (weekly planning, monthly review, gift planning, or your own). A routine repeats like an event (same options: every week on Sunday, every 2 weeks, the 1st of the month…; it shows on the planner at its time) and has ordered steps with guidance text, like a planning handbook. Running it opens a resumable, step-by-step session: *Last time* (how the previous plan went), *Reflect*, *Checklist*, *Review* (live lists: did these happen?, open tasks to carry forward, upcoming birthdays, people you haven't seen, the week ahead, deadlines, any saved view, each with quick ＋ Task / ＋ Event / reschedule actions) *Goals* (progress, what's scheduled, your plan; schedule it) and *Scheduling* (plan the period's things: ＋ Plan something offers the planner's tap-a-moment choices (event, task, note, all-day event, task for the day, an event of each kind; the step can be limited to some kinds) at a day and time you pick, and the step lists what it has planned: shopping trips, dinners, times to reach out; tap one to open it). The planner shows routines that are due; each occurrence can go on your Google Calendar with a link to start. |

Each record has a **case file** page: editable fields, notes (pin the important ones — gift ideas, allergies…;
edit any of them in place), linked records, linked tasks, and a timeline of every past/upcoming calendar event
and note it's linked to.

## Data model

- **Entity types** — built-in `Person`, `Project`, `Goal`, `Task`, plus custom types with your own fields
  (text, number, date, choice, checkbox, phone, email, link, labeled lists, tags and person). Manage them from Library → *Types*.
  Built-in types have 🔒 **core fields** that the app relies on (Person: phones, emails, birthday, address, company, tags;
  Task: due, priority, assignee (a person: their emoji or initials show on the task, and the Library can filter by it); Project: status, due date, tags; Goal: tags). Groupings like Friend / Family or a goal's
  Health / Fitness are tags (they were choice fields once; old values are migrated to tags automatically). They're defined in code and can't be renamed, retyped or deleted,
  only hidden or reordered, so app updates can evolve them. You can add your own fields to any type (e.g. *Discord*
  on Person).
- **Important dates** — Person has a 🔒 *Important dates* list (💍 Anniversary, ✨ First met…), and any type can add a
  *Dates (yearly)* field. Like birthdays, they come round every year: they show in the planner's all-day row and
  *Coming up*, in planning sessions ("Birthdays & special days"), in "anniversary within" filters, and as yearly
  all-day calendar entries with a reminder the day before (Settings → Default reminders to turn off). The year is
  optional; when known it counts ("11 years", "turns 36").
- **Tags** — a *Tags* field holds a set of tag ids. Tags are shared definitions (name, optional emoji, color), managed
  in Library → *Types* → Tags or created on the spot from any Tags field. Person and Project have a 🔒 Tags field built
  in (Task starts with one you can remove); add one to any type or event kind. Filter with *Tags includes / doesn't include*, or *Tagged* (any of a record's Tags fields). Tapping a tag anywhere opens its collection: the Library with every filter reset but *Tagged includes* that tag. Deleting a tag just stops
  records showing it.
- **List fields** — ordered, labeled entries (`[{ label: 'mobile', value: '…' }]`): phones, emails, or any labeled
  list. The first entry is the preferred one; a person's page offers Call / Text / Email for it.
  Back in the app after one, it asks whether you reached them ("We talked" / "Left a message" / "Didn't connect"
  for a call; yes or no for a text or email, with an optional note) and logs a 💬 *Reach out* event on their
  timeline, so you can see who you've kept up with. It still asks if the app was closed meanwhile (within 2 hours).
- **Entities** — records of a type. Each can have its own emoji and color (tap the icon on its page: every hue in five shades, any color from the device's picker, or typed as hex); otherwise it uses its type's. That look follows it everywhere: planner events/tasks linked to it, the Library, tags/chips and goal widgets.
- **Links** — undirected many-to-many links between any two entities (e.g. a task ↔ a friend).
- **Calendar events** — many-to-many linked to entities via `entityIds`; that's what builds each entity's timeline.
  On the planner an event with two or more people shows each one as their own emoji, or their initials, in their
  colour (four or more: the first two and "+N"); with one person it takes that person's look.
- **Event kinds** — e.g. 🏋️ Workout, ☕ Time together, 🍽️ Food log (Library → Types). A kind has a look, its own
  fields (distance, calories…) and an outcome mode: *mark each one* (counts only once marked happened), *counts
  unless cancelled*, or *just a log*.
- **Check-ins** — a kind can be a *check-in* kind (💧 Water, 📖 Reading): its events are quick logs of a habit
  ("+2 glasses"), instant and always counted, kept off the schedule, the week strip and Google Calendar. Log them
  with ＋1 on Today's *Check-ins* card or on a goal tile; a goal's page lists its history. A goal you log
  yourself is a goal counting its own check-in kind (made for it automatically); the old per-goal logs were moved
  over as check-ins (`src/lib/checkins.ts`), and deleting such a goal deletes its kind and check-ins.
- **Outcomes** — an event is planned, then happened ✅, cancelled (by me / by them, with a reason) or missed.
  The planner asks "Did these happen?" for past events that need an answer; cancelling offers *Reschedule*, which
  links the follow-up to the original. Timelines show each outcome and a summary ("3 happened · 1 cancelled");
  "last contact" and event-based goals only count what happened. In Google Calendar, ✅ / ✕ before the title
  show the outcome, and adding or removing them there records it in Casebook.
- **Saved views** — a named filter (types + conditions matched all/any + linked-to + sort) with an emoji and color. The chip bar order and hidden chips are saved too.
- **Notes** — records of the built-in 📝 Note type, the light sibling of a task: just text (the record's title,
  over as many lines as you like), a *when* (`fields.at`, defaults to when it's written) and a pin, plus tags and
  links like any record. No duration, repeat or outcome. One note can be about several people or projects; it
  shows on each one's case file (and timeline), on the planner on its day, and in the Library (*Notes* chip).
  Edit one in place (text, when, tags, what it's about, space), or open its own page. Deleting a record deletes
  the notes that are only about it. Pinned notes go into calendar reminders. An event's own *Notes* box stays
  its description (it syncs with Google Calendar). Before, a note belonged to one record and each day had a
  "plan for the day" text: both are migrated (on load, on sync and on restore, see `src/lib/notes.ts`) into Note
  records, day notes tagged 🗓️ Plan at 8:00 that day, with tombstones so older devices drop the old copies.
- **Repeating events** — an event with a `repeat` rule (every N days/weeks/months/years; weekdays; ends never, on a
  date or after N times) is a *series*: one record whose start/end are the first occurrence. Occurrences are
  generated, never stored, with the id `seriesId~yyyy-MM-dd` (the original date), about a year either side of today.
  Changing one occurrence (an outcome, a move, an edit, a delete) stores an *exception*: a separate record with that
  same id, so two devices marking different occurrences never overwrite each other. An outcome always applies to one
  occurrence; moving, resizing or editing one asks *this event* / *this and following* (which splits the series);
  deleting also offers *all events*. In Google Calendar each occurrence in the sync window is its own event; marking,
  moving or deleting one there changes just that occurrence. See `src/lib/repeat.ts`.
- **Repeating tasks** — a task with a `repeat` rule: ticking it off creates the next one (next date, same details and
  links) and hands the rule over; a long-overdue one jumps to the next date from today. Later repeats show ahead of
  time as faint previews on the planner (they open the current task). Moving a repeating task's time slot asks
  whether the following ones take the new time too.
- **Tasks on the calendar** — every task has a due date (today unless you pick another; tasks from before this
  are due the day they were made). A task can carry a time slot (`start` + `duration`), which puts it on the day
  timeline next to events; without one it's an "any time" task in its due day's all-day row, with a checkbox
  (today's row also holds open tasks from earlier days, marked overdue, and the ones ticked off today).
- **Goals** measure progress per day / week / month / total from one of:
  - *check-ins you log* (e.g. glasses of water; the goal gets a check-in kind of its own),
  - *events of a kind*, counted or a field added up (workouts, miles run),
  - *calendar events* linked to the goal **or to anything linked to the goal** (link "Connect with friends" to your friends and every hangout counts),
  - *completed tasks* linked to the goal.

- **Spaces** — every record (entity, note, event, link, check-in) belongs to one space: *This device*
  or a Google account (see below). A link between records in different spaces is stored in the more private one.
  Types, event kinds, tags and saved views aren't tied to a space; they go to every space so all devices share them.
- **Imports** — *Library → Import* reads a contacts file (.vcf from iCloud, Google, Outlook or Android). Each
  contact is matched to people you already have: the same contact imported before, then the same phone or email,
  then the same name (only merged if you choose). New people are tagged with the import's batch so the whole import
  can be undone (Settings → Your data). Imported people remember their contact (`sources`, with a snapshot of the
  imported values), so re-importing updates contact fields except ones you've changed in Casebook. The demo data is
  just another batch (`demo`).
- **Sync metadata** — each record carries `updatedAt` (and `space`); deleted records leave a tombstone
  (`deleted`, keyed `collection:id`) so the deletion syncs instead of the record coming back.

**Where it's stored.** Each device keeps a full working copy in the browser's `localStorage`, so the app works
offline and opens instantly. Records in a Google space also sync, through one JSON file per space in that
account's Google Drive, and its events and tasks sync both ways with that account's Casebook calendar. There's no
Casebook server: the browser talks to Google directly. Records in *This device* never leave it; **Data → Export**
backs up everything as a file. A new install starts empty. **Demo data** (Planner welcome card, or the switch in
Settings → Your data) adds example records tagged `demo` and kept on this device only; turning it off removes
every demo record and nothing else. **Start fresh** erases everything.

## Appearance

Settings → *Appearance* (kept per device): a **theme** (Rounded, Sharp, Bevel, Liquid Glass: see-through frosted
surfaces over a wash of the accent, a bright rim, a floating tab bar; solid again with Reduce transparency; `bezel`
in the code) for the look of buttons, cards and fields, with Auto / Light / Dark; an **accent colour** picked like
any other colour (every hue in five shades, any colour, or hex), from which the whole palette is drawn for light and
dark (neutrals faintly tinted toward it, the accent darkened or lightened until it reads, text on it by contrast;
the old named themes became their accents); and a density (Compact, Comfortable). The stylesheet only uses tokens
(colours, `--r-*` radii, `--bw` border width, `--d` density multiplier, `--fs` font size); `src/lib/theme.ts`
computes them and applies them on `<html>` before the first paint.

**Motion.** The tab bar's selection is one pill that springs from tab to tab (its leading edge sets off
first, so it stretches on the way and overshoots a little as it lands) while the bar gives a soft flex; each
screen slides in from the side it comes from. In the Planner, the outline on the day you're looking at is
one element too: it springs to a day you tap, follows the timeline while you swipe it (spanning the three
days in the 3-day view), and the week strip and month slide in when the swipe carries into a new one; a
month follows your finger when you swipe it. Reduce Motion turns the springs and slides off.

## Spaces: sync across devices and share with family

**Shared / Just me.** With one shared Google account and one of your own (the usual household setup), every record
is simply *👥 Shared* or *🔒 Just me*: a toggle on every record, new records go wherever your last one went, and
lists only mark private records (🔒). *This device only* isn't offered once an account exists; records still
stuck there get a one-time offer to move them. Other setups keep the full space picker.

Every record (person, event, task, note, link, check-in) lives in a **space**:

- **📱 This device**: stays on this device only.
- **A Google account**: records sync through that account's Google Drive (a hidden app folder only Casebook can
  see) and its events and tasks go to a **Casebook** calendar there, with reminders, so Google Calendar notifies
  you even when Casebook is closed.

Add as many Google accounts as you like (**Settings → Spaces & sync → Add Google account**). To share with
someone, add an account you both sign in to (e.g. a family account) and mark it **Shared**: everyone who adds
that account gets its records. Keep private things in your own account's space; a private note or task can
still be linked to a shared person, and the link stays private. Shared calendars never get private notes or links.

Each editor has a space switcher (shown once you have more than one space), records show a small space badge,
and Library filters can pick spaces.

**What changed elsewhere.** When a sync brings in changes made on another device or by someone you share with (a
space's Drive file, or edits made in Google Calendar), Casebook says so: coming back to the app (it opens, or
returns from the background) shows a *While you were away* popup with counts by kind (tasks completed and added,
events added, changed and removed, new projects, people, notes…, check-ins); while you're using it, a toast
says the same. A space's first sync isn't announced. See `src/lib/debrief.ts`.

**How sync works.** Each space is one JSON file. Every record carries `updatedAt`; merging keeps the newest
version of each record, and deletions are remembered (as tombstones) so they reach other devices instead of
coming back. Sync runs a few seconds after changes, every few minutes while open, on reconnect and on reopen.
Google sign-ins last about an hour and need a tap to renew (browser rule), so after that the planner shows
**Sign in to sync** (one tap per account).

<a id="google-calendar-sync-setup"></a>
### One-time setup: Google Cloud (about 10 minutes, free)

1. Open the [Google Cloud console](https://console.cloud.google.com/) and create a project (e.g. "Casebook").
2. **APIs & Services → Library**: enable **Google Calendar API** and **Google Drive API**.
3. **Google Auth Platform → Branding**: app name, support email. **Audience**: External, keep it in **Testing**,
   and add every Google account that will use Casebook under **Test users** (yours, your spouse's, and the shared one).
   **Data access**: add the scopes `.../auth/calendar.app.created`, `.../auth/drive.appdata` and `email`.
4. **Google Auth Platform → Clients → Create client → Web application**:
   - Authorized JavaScript origins: `https://canyonturtle.github.io` (add `http://localhost:5173` for local development)
   - Authorized redirect URIs: `https://canyonturtle.github.io/abc2/` (used by the "full-page redirect" sign-in fallback)
5. Copy the **Client ID** (`…apps.googleusercontent.com`; the client secret isn't used) and either paste it in
   **Settings → Spaces & sync → Google OAuth client ID**, or set the repo variable `GOOGLE_CLIENT_ID`
   (**Settings → Secrets and variables → Actions → Variables**) and re-run the deploy workflow.
6. In Casebook: **Settings → Add Google account**. Google shows "hasn't verified this app" → *Continue*.

**On your iPhone:** install the Google Calendar app, sign in to the accounts whose Casebook calendars you want
reminders from, and allow notifications. Calendar links open in Safari (iOS doesn't let Home Screen apps claim
links); sign in there too and it works like another device.

All-day events remind the day before at your "all-day time" (default 9:00); "any time" tasks appear as a short
entry at that time on their day.

Calendars sync **both ways**. Edits made to a Casebook calendar in Google Calendar (or the iPhone Calendar app)
come back on the next sync: moving or resizing an entry, renaming it, changing its reminders or location, and
ticking a task's ☐ to ✅. Deleting an event deletes it in Casebook; deleting a task's entry only unschedules the
task. Events created directly in a Casebook calendar become Casebook events in that space. Repeating events and
description edits stay Google-only. If the record also changed in Casebook after the Google edit, Casebook's
version wins.

## Sign-in helper (optional): stay signed in

Without it, Google sign-ins last an hour (a web page can't hold the secret a refresh token needs). The helper is a
small Cloudflare Worker (`server/auth`) that holds the OAuth client secret: sign-in becomes a one-time redirect, and
the Worker returns the refresh token *sealed* together with the public half of a key this device made (its private
half can't be read by any script). Renewals are signed by that key, so a copied blob is useless elsewhere. The Worker
stores nothing. Revoking Casebook in your Google account (Security → Third-party access) ends it everywhere.

Setup (once):

1. **Google Cloud** → *APIs & Services*:
   - *OAuth consent screen* → **Publish app** (to *In production*). In *Testing*, Google expires refresh tokens after
     7 days. Unverified is fine for personal use; you'll click through an "unverified app" notice once per account.
   - *Credentials* → your OAuth client (type *Web application*): make sure **Authorized redirect URIs** has
     `https://canyonturtle.org/abc2/` (the app's real address; GitHub Pages serves it from your custom domain), and copy the **client secret**.
2. **Deploy**: for now the Worker is deployed from CanyonTurtle/mvpgc, whose `cloudflare` environment holds the
   Cloudflare credentials. Add the client secret there once as the secret `GOOGLE_CLIENT_SECRET`, then Actions →
   *Casebook sign-in helper* → *Run workflow* (with your client ID). It tests and deploys `server/auth` from this
   repo to `https://casebook-auth.canyonturtle.org`, creates the seal key in Cloudflare the first time (it never
   touches GitHub, and redeploys keep it), and checks the helper answers.
3. The app's Pages build uses that URL (`VITE_AUTH_URL`; a repository variable `AUTH_URL` overrides it).
4. On each phone, the next "Sign in to sync" goes through Google once (with a consent screen); after that, sign-ins
   renew on their own.

`npm test` in `server/auth` runs the Worker's tests (no account needed).

## Install & offline

Casebook is a **mobile-first PWA**. Open it on your phone and use *Add to Home Screen* (iOS Safari: Share → Add to
Home Screen; Android Chrome: the install prompt / menu → Install app). It then launches full-screen like a native app.

- A service worker (Workbox, via `vite-plugin-pwa`) precaches the whole app shell, so it opens with no connection.
- Every device keeps a full local copy, so everything (adding events, tasks, notes, goal check-ins) works
  offline; changes sync to Google when you're back online.
- The app asks the browser for *persistent storage* so your data isn't evicted.
- When a new version is deployed you get a "new version available · Reload" prompt instead of a surprise reload.

Layout: phones get a bottom tab bar, bottom-sheet dialogs and a Schedule / Tasks switcher on the planner (swipe
left/right to change day); tablets get a side rail; desktops get the full sidebar with planner + tasks side by side.

## Deploy (GitHub Pages)

`.github/workflows/deploy.yml` builds and publishes on every push to `main` (or run it manually from the Actions tab).
One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
The site is served at `https://<user>.github.io/<repo>/`; the workflow sets the correct base path automatically.

## Develop

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # static site in dist/ (hash routing, deploy anywhere)
npm run check:phone   # build, then replay phone situations in a headless browser (see below)
```

`check:phone` (`scripts/check-phone.mjs`) simulates the phone behaviours that have broken the app before,
and the Library's select / bulk edit / tag / delete flows. The behaviours are Safari's keyboard, the iPhone
Home Screen app's short viewport, and its unreported keyboard. Run it after touching `src/lib/viewport.ts`,
sheets or the Library. It needs Playwright's Chromium (`npx playwright install chromium` if it's missing).
When a device misbehaves, turn on Settings → About → *Show screen & keyboard readout*, then add what it
shows as a scenario before fixing. What iOS has been seen doing is written up at the top of `viewport.ts`.

Stack: Vite, React 19, TypeScript, zustand (persisted store), react-router, date-fns. Google sync: Google Identity Services (token model), Drive API v3 (appDataFolder) and Calendar API v3, called from the browser.
