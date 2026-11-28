# Casebook

A hybrid **day planner + goal tracker + personal CRM**, inspired by the missionary "Area Book" app:
a specialised day planner that keeps a running case file on the people (and projects, goals…) in your life.

## Screens

| Screen | What it does |
| --- | --- |
| **Planner** (`/`) | Day timeline (click an empty slot to add an event), week strip, "plan for the day" note, tasks due today + overdue, upcoming birthdays/project deadlines, goal progress at a glance. |
| **Goals** (`/goals`) | Dashboard of goal widgets (progress ring, streak, or bar chart). Drag to reorder. Log check-ins inline. |
| **Search** (`/entities`) | Search across every record — titles, fields *and notes* — filtered by type. Opens each record's case file. |

Each record has a **case file** page: editable fields, notes (pin the important ones — gift ideas, allergies…),
linked records, linked tasks, and a timeline of every past/upcoming calendar event it's linked to.

## Data model

- **Entity types** — built-in `Person`, `Project`, `Goal`, `Task`, plus custom types with your own fields
  (text, number, date, choice, checkbox, phone, email, link). Manage them from Search → *Manage types*.
- **Entities** — records of a type.
- **Links** — undirected many-to-many links between any two entities (e.g. a task ↔ a friend).
- **Calendar events** — many-to-many linked to entities via `entityIds`; that's what builds each entity's timeline.
- **Notes** — timestamped, pinnable notes on any entity.
- **Goals** measure progress per day / week / month / total from one of:
  - *manual check-ins* (e.g. miles run),
  - *calendar events* linked to the goal **or to anything linked to the goal** (link "Connect with friends" to your friends and every hangout counts),
  - *completed tasks* linked to the goal.

Data lives in the browser's `localStorage` (no server). Use **Data → Export** to back up or move devices.
First launch loads demo data; **Data → Start fresh** clears it.

## Develop

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # static site in dist/ (hash routing, deploy anywhere)
```

Stack: Vite, React 19, TypeScript, zustand (persisted store), react-router, date-fns.
