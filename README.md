# Casebook

A hybrid **day planner + goal tracker + personal CRM**, inspired by the missionary "Area Book" app:
a specialised day planner that keeps a running case file on the people (and projects, goals…) in your life.

## Screens

| Screen | What it does |
| --- | --- |
| **Planner** (`/`) | Day timeline of events **and time-blocked tasks** (tap an empty slot to add either). Drag to move (long-press on touch, click-drag with a mouse), drag the bottom edge to resize; snaps to 15 min. Week strip, "plan for the day" note, tasks due today + overdue (🕒 puts one on the timeline), upcoming birthdays/deadlines, goal progress. |
| **Goals** (`/goals`) | Dashboard of goal widgets (progress ring, streak, or bar chart). Drag to reorder. Log check-ins inline. |
| **Library** (`/library`) | Everything you track, organized by an editable chip bar of **saved views** and types. Search names, fields and notes; the funnel builds a filter (types, field conditions, *last event together*, linked to…, sort) that you can save as a view with its own emoji and color. Views also appear as chips in the tagging picker, so you can tag e.g. everyone in "Friends & family" in a few taps. |

Each record has a **case file** page: editable fields, notes (pin the important ones — gift ideas, allergies…),
linked records, linked tasks, and a timeline of every past/upcoming calendar event it's linked to.

## Data model

- **Entity types** — built-in `Person`, `Project`, `Goal`, `Task`, plus custom types with your own fields
  (text, number, date, choice, checkbox, phone, email, link). Manage them from Search → *Manage types*.
- **Entities** — records of a type. Each can have its own emoji and color (tap the icon on its page); otherwise it uses its type's. That look follows it everywhere: planner events/tasks linked to it, search results, tags/chips and goal widgets.
- **Links** — undirected many-to-many links between any two entities (e.g. a task ↔ a friend).
- **Calendar events** — many-to-many linked to entities via `entityIds`; that's what builds each entity's timeline.
- **Saved views** — a named filter (types + conditions matched all/any + linked-to + sort) with an emoji and color. The chip bar order and hidden chips are saved too.
- **Notes** — timestamped, pinnable notes on any entity.
- **Tasks on the calendar** — a task can carry a time slot (`start` + `duration`), which puts it on the day timeline next to events; without one it's an "any time" task for its due day.
- **Goals** measure progress per day / week / month / total from one of:
  - *manual check-ins* (e.g. miles run),
  - *calendar events* linked to the goal **or to anything linked to the goal** (link "Connect with friends" to your friends and every hangout counts),
  - *completed tasks* linked to the goal.

Data lives in the browser's `localStorage` (no server). Use **Data → Export** to back up or move devices.
First launch loads demo data; **Data → Start fresh** clears it.

## Install & offline

Casebook is a **mobile-first PWA**. Open it on your phone and use *Add to Home Screen* (iOS Safari: Share → Add to
Home Screen; Android Chrome: the install prompt / menu → Install app). It then launches full-screen like a native app.

- A service worker (Workbox, via `vite-plugin-pwa`) precaches the whole app shell, so it opens with no connection.
- All data is local, so everything — adding events, tasks, notes, goal check-ins — works offline.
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
```

Stack: Vite, React 19, TypeScript, zustand (persisted store), react-router, date-fns.
