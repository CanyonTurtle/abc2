import { format, parseISO } from 'date-fns'
import { useState, type CSSProperties } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { LookFields } from '../components/Appearance'
import { SpacePicker } from '../components/Spaces'
import { Empty, Modal } from '../components/ui'
import { COLORS } from '../lib/palette'
import { describeCadence, dueAt, periodLabel, routineState, SOURCES, TEMPLATES, type RoutineTemplate } from '../lib/routines'
import { uid, useStore } from '../store'
import type { ReviewSource, Routine, RoutineStep, StepKind } from '../types'

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const STEP_KINDS: { v: StepKind; label: string; icon: string; hint: string }[] = [
  { v: 'lastTime', label: 'Last time', icon: '↩︎', hint: 'What the previous session planned, and how it went' },
  { v: 'reflect', label: 'Reflect', icon: '✍️', hint: 'A question to answer in writing' },
  { v: 'review', label: 'Review', icon: '🔎', hint: 'A live list (birthdays, open tasks, a saved view…) with quick actions' },
  { v: 'goals', label: 'Goals', icon: '🎯', hint: 'Each goal’s progress; decide and schedule what you’ll do' },
  { v: 'checklist', label: 'Checklist', icon: '☑️', hint: 'Fixed items to tick off' },
]
const stateLabel = { upcoming: 'Next', due: 'Due now', inProgress: 'In progress', done: 'Done' } as const

/** Planning routines: weekly planning, monthly review… each a guided, resumable session on a cadence. */
export function Routines() {
  const routines = useStore((s) => s.routines)
  const sessions = useStore((s) => s.sessions)
  const nav = useNavigate()
  const [editing, setEditing] = useState<Routine | null>(null)
  const [picking, setPicking] = useState(false)
  const [history, setHistory] = useState<Routine | null>(null)

  return (
    <div className="screen routines">
      <header className="screen-head">
        <div>
          <h1>Routines</h1>
          <div className="muted">Planning on a rhythm: step by step, connecting goals and people to your week.</div>
        </div>
        <button className="btn primary" onClick={() => setPicking(true)}>
          ＋ Routine
        </button>
      </header>
      {routines.length === 0 && (
        <Empty>
          No routines yet. Start with <b>Weekly planning</b>: it reviews last week, carries tasks forward, and plans your week
          around goals and people.
          <div style={{ marginTop: 12 }}>
            <button className="btn primary" onClick={() => setPicking(true)}>
              Choose a routine
            </button>
          </div>
        </Empty>
      )}
      <ul className="routine-list">
        {routines.map((r) => {
          const st = routineState(r, sessions)
          const done = sessions.filter((x) => x.routineId === r.id && x.completedAt).length
          return (
            <li key={r.id} className="card routine-card" style={{ '--c': r.color } as CSSProperties}>
              <div className="routine-top">
                <span className="result-icon">{r.icon}</span>
                <span className="result-main">
                  <span className="result-title">{r.name}</span>
                  <span className="muted small">
                    {describeCadence(r.cadence)} · {r.steps.length} steps{r.calendar ? ' · 🔔 in calendar' : ''}
                  </span>
                </span>
                <button className="link-btn small" onClick={() => setEditing(r)}>
                  Edit
                </button>
              </div>
              <div className="routine-status">
                <span className={'pill st-' + st.state}>
                  {stateLabel[st.state]}
                  {st.state === 'upcoming'
                    ? ` · ${format(dueAt(r.cadence, st.start), 'EEE MMM d')}`
                    : st.state === 'done'
                      ? ` · next ${format(dueAt(r.cadence, st.next), 'EEE MMM d')}`
                      : ` · ${periodLabel(r.cadence, st.start)}`}
                </span>
                {done > 0 && (
                  <button className="link-btn small" onClick={() => setHistory(r)}>
                    {done} done
                  </button>
                )}
                <span className="spacer" />
                <button className={'btn small' + (st.state === 'due' || st.state === 'inProgress' ? ' primary' : '')} onClick={() => nav(`/routines/${r.id}`)}>
                  {st.state === 'inProgress' ? `Resume · step ${(st.session?.step ?? 0) + 1}/${r.steps.length}` : st.state === 'done' ? 'Open' : 'Start'}
                </button>
              </div>
            </li>
          )
        })}
      </ul>
      {picking && (
        <TemplatePicker
          onClose={() => setPicking(false)}
          onPick={(t) => {
            setPicking(false)
            setEditing(fromTemplate(t))
          }}
        />
      )}
      {editing && <RoutineEditor initial={editing} onClose={() => setEditing(null)} />}
      {history && <History routine={history} onClose={() => setHistory(null)} />}
    </div>
  )
}

function fromTemplate(t: RoutineTemplate | null): Routine {
  const space = useStore.getState().defaultSpace
  if (!t) return { id: uid(), name: '', icon: '🧭', color: COLORS[0], cadence: { unit: 'week', weekday: 0, time: '19:00' }, steps: [], calendar: true, space }
  return { id: uid(), name: t.name, icon: t.icon, color: t.color, cadence: { ...t.cadence }, steps: t.steps(), calendar: true, minutes: 30, space }
}

function TemplatePicker({ onClose, onPick }: { onClose: () => void; onPick: (t: RoutineTemplate | null) => void }) {
  return (
    <Modal title="New routine" onClose={onClose}>
      <ul className="result-list">
        {TEMPLATES.map((t) => (
          <li key={t.name}>
            <button className="result" style={{ '--c': t.color } as CSSProperties} onClick={() => onPick(t)}>
              <span className="result-icon">{t.icon}</span>
              <span className="result-main">
                <span className="result-title">{t.name}</span>
                <span className="muted small">{t.blurb}</span>
              </span>
            </button>
          </li>
        ))}
        <li>
          <button className="result" onClick={() => onPick(null)}>
            <span className="result-icon">＋</span>
            <span className="result-main">
              <span className="result-title">Start from scratch</span>
              <span className="muted small">Write your own steps, like your own planning handbook</span>
            </span>
          </button>
        </li>
      </ul>
    </Modal>
  )
}

function RoutineEditor({ initial, onClose }: { initial: Routine; onClose: () => void }) {
  const upsert = useStore((s) => s.upsertRoutine)
  const del = useStore((s) => s.deleteRoutine)
  const views = useStore((s) => s.views)
  const exists = useStore((s) => s.routines.some((x) => x.id === initial.id))
  const [r, setR] = useState<Routine>(initial)
  const c = r.cadence
  const setStep = (i: number, p: Partial<RoutineStep>) => setR({ ...r, steps: r.steps.map((s, j) => (j === i ? { ...s, ...p } : s)) })
  const move = (i: number, d: number) => {
    const st = [...r.steps]
    const j = i + d
    if (j < 0 || j >= st.length) return
    ;[st[i], st[j]] = [st[j], st[i]]
    setR({ ...r, steps: st })
  }
  const addStep = (kind: StepKind) =>
    setR({
      ...r,
      steps: [
        ...r.steps,
        {
          id: uid(),
          kind,
          title: STEP_KINDS.find((k) => k.v === kind)!.label,
          ...(kind === 'review' ? { source: { type: 'birthdays', days: 21 } as ReviewSource } : {}),
          ...(kind === 'checklist' ? { items: [] } : {}),
        },
      ],
    })
  const save = () => {
    if (!r.name.trim()) return
    upsert({ ...r, name: r.name.trim(), steps: r.steps.map((s) => ({ ...s, items: s.items?.map((x) => x.trim()).filter(Boolean) })) })
    onClose()
  }

  return (
    <Modal
      wide
      title={exists ? `Edit ${initial.name}` : 'New routine'}
      onClose={onClose}
      footer={
        <>
          {exists && (
            <button
              className="btn danger ghost"
              onClick={() => {
                if (confirm(`Delete “${r.name}” and its history?`)) {
                  del(r.id)
                  onClose()
                }
              }}
            >
              Delete
            </button>
          )}
          <span className="spacer" />
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!r.name.trim()} onClick={save}>
            Save
          </button>
        </>
      }
    >
      <div className="form">
        <label>
          Name
          <input value={r.name} placeholder="e.g. Weekly planning" onChange={(e) => setR({ ...r, name: e.target.value })} />
        </label>
        <LookFields icon={r.icon} color={r.color} onChange={(p) => setR({ ...r, ...(p.icon && { icon: p.icon }), ...(p.color && { color: p.color }) })} />
        <div className="row wrap cadence-row">
          <label>
            Every
            <select value={c.unit} onChange={(e) => setR({ ...r, cadence: { ...c, unit: e.target.value as Routine['cadence']['unit'] } })}>
              <option value="day">day</option>
              <option value="week">week</option>
              <option value="month">month</option>
            </select>
          </label>
          {c.unit === 'week' && (
            <label>
              On
              <select value={c.weekday ?? 0} onChange={(e) => setR({ ...r, cadence: { ...c, weekday: Number(e.target.value) } })}>
                {WEEKDAYS.map((d, i) => (
                  <option key={d} value={i}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
          )}
          {c.unit === 'month' && (
            <label>
              On day
              <select value={c.monthDay ?? 1} onChange={(e) => setR({ ...r, cadence: { ...c, monthDay: Number(e.target.value) } })}>
                {Array.from({ length: 28 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            At
            <input type="time" value={c.time} onChange={(e) => setR({ ...r, cadence: { ...c, time: e.target.value || '09:00' } })} />
          </label>
        </div>
        <div className="row wrap">
          <SpacePicker value={r.space ?? 'local'} onChange={(space) => setR({ ...r, space })} label="Space (a shared space lets you plan together)" />
          <label className="check">
            <input type="checkbox" checked={!!r.calendar} onChange={(e) => setR({ ...r, calendar: e.target.checked })} />
            Put it on my calendar (reminder + link to start)
          </label>
        </div>

        <div className="label">Steps</div>
        <ol className="step-editor">
          {r.steps.map((s, i) => (
            <li key={s.id} className="step-edit">
              <div className="row">
                <span className="step-kind" title={STEP_KINDS.find((k) => k.v === s.kind)?.hint}>
                  {STEP_KINDS.find((k) => k.v === s.kind)?.icon}
                </span>
                <input className="grow" value={s.title} onChange={(e) => setStep(i, { title: e.target.value })} aria-label="Step title" />
                <span className="fe-actions">
                  <button type="button" className="icon-btn" onClick={() => move(i, -1)} aria-label="Move up">
                    ↑
                  </button>
                  <button type="button" className="icon-btn" onClick={() => move(i, 1)} aria-label="Move down">
                    ↓
                  </button>
                  <button type="button" className="icon-btn" onClick={() => setR({ ...r, steps: r.steps.filter((_, j) => j !== i) })} aria-label="Remove step">
                    ✕
                  </button>
                </span>
              </div>
              <textarea
                rows={2}
                placeholder="Guidance: what to consider, and why (your handbook)"
                value={s.guidance ?? ''}
                onChange={(e) => setStep(i, { guidance: e.target.value })}
              />
              {s.kind === 'checklist' && (
                <textarea
                  rows={3}
                  placeholder="One item per line"
                  value={(s.items ?? []).join('\n')}
                  onChange={(e) => setStep(i, { items: e.target.value.split('\n') })}
                />
              )}
              {s.kind === 'review' && s.source && (
                <div className="row wrap">
                  <select
                    value={s.source.type}
                    aria-label="List"
                    onChange={(e) => {
                      const t = e.target.value as ReviewSource['type']
                      const def = SOURCES.find((x) => x.type === t)!
                      setStep(i, { source: (t === 'view' ? { type: 'view', viewId: views[0]?.id ?? '' } : def.days ? { type: t, days: def.days } : { type: t }) as ReviewSource })
                    }}
                  >
                    {SOURCES.map((x) => (
                      <option key={x.type} value={x.type} disabled={x.type === 'view' && !views.length}>
                        {x.label}
                      </option>
                    ))}
                  </select>
                  {'days' in s.source && (
                    <label className="inline">
                      days
                      <input
                        type="number"
                        min={1}
                        max={365}
                        style={{ width: 70 }}
                        value={s.source.days}
                        onChange={(e) => setStep(i, { source: { ...s.source!, days: Math.max(1, Number(e.target.value) || 1) } as ReviewSource })}
                      />
                    </label>
                  )}
                  {s.source.type === 'view' && (
                    <select value={s.source.viewId} aria-label="View" onChange={(e) => setStep(i, { source: { type: 'view', viewId: e.target.value } })}>
                      {views.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.icon} {v.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
        <div className="row wrap add-steps">
          {STEP_KINDS.map((k) => (
            <button key={k.v} type="button" className="btn small" title={k.hint} onClick={() => addStep(k.v)}>
              {k.icon} {k.label}
            </button>
          ))}
        </div>
      </div>
    </Modal>
  )
}

function History({ routine, onClose }: { routine: Routine; onClose: () => void }) {
  const sessions = useStore((s) => s.sessions)
  const done = sessions.filter((x) => x.routineId === routine.id && x.completedAt).sort((a, b) => b.period.localeCompare(a.period))
  return (
    <Modal title={`${routine.icon} ${routine.name}: history`} onClose={onClose}>
      <ul className="plain-list history-list">
        {done.map((s) => (
          <li key={s.id}>
            <Link to={`/routines/${routine.id}?period=${s.period}`} onClick={onClose}>
              {periodLabel(routine.cadence, parseISO(s.period))}
            </Link>
            <span className="muted small">
              {' '}
              · finished {format(new Date(s.completedAt!), 'MMM d')} · {s.created.length} planned
            </span>
            {routine.steps
              .filter((st) => st.kind === 'reflect' && s.answers[st.id]?.text)
              .slice(-1)
              .map((st) => (
                <div key={st.id} className="small pre muted">
                  {st.title}: {s.answers[st.id]!.text}
                </div>
              ))}
          </li>
        ))}
      </ul>
    </Modal>
  )
}
