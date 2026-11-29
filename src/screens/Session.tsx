import { allOccurrences } from '../lib/repeat'
import { addDays, format, parseISO } from 'date-fns'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { draftTarget, eventTarget, PlanItemEditor, type EditTarget } from '../components/EventEditor'
import { DateButton, Empty } from '../components/ui'
import { goalConfig, goalStats, periodLabel as goalPeriodLabel } from '../lib/goals'
import { eventStatus, kindOf, OUTCOME_LABEL } from '../lib/outcomes'
import { describeSchedule, periodLabel, previousSession, routineState, reviewItems, type ReviewItem } from '../lib/routines'
import { lookOf, uid, useStore } from '../store'
import type { PlanSession, Routine, RoutineStep, StepAnswer } from '../types'

/**
 * A planning session: the routine's steps one at a time. Everything is saved as you go, so you can
 * stop and pick up later; tasks and events you create are remembered, and the next session's
 * "Last time" step shows how they went.
 */
export function Session() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const routine = useStore((s) => s.routines.find((r) => r.id === id))
  const sessions = useStore((s) => s.sessions)
  const upsertSession = useStore((s) => s.upsertSession)
  const key = params.get('period') || (routine ? routineState(routine, []).key : '')
  const session = sessions.find((x) => x.routineId === id && x.period === key)

  // open = start (or resume) the session for this period
  useEffect(() => {
    if (routine && !session)
      upsertSession({ id: uid(), routineId: routine.id, period: key, startedAt: new Date().toISOString(), step: 0, answers: {}, created: [], space: routine.space })
  }, [routine, session, key, upsertSession])

  if (!routine) return <Empty>That routine no longer exists. <Link to="/routines">Routines</Link></Empty>
  if (!session) return null
  return <Runner routine={routine} session={session} />
}

function Runner({ routine, session }: { routine: Routine; session: PlanSession }) {
  const upsertSession = useStore((s) => s.upsertSession)
  const nav = useNavigate()
  const total = routine.steps.length
  const finished = !!session.completedAt && session.step >= total
  const i = Math.min(session.step, total)
  const step = routine.steps[i]
  const save = (p: Partial<PlanSession>) => upsertSession({ ...useStore.getState().sessions.find((x) => x.id === session.id)!, ...p })
  const go = (n: number) => {
    save({ step: n })
    window.scrollTo({ top: 0 })
  }
  const answer = (stepId: string, p: Partial<StepAnswer>) => {
    const cur = useStore.getState().sessions.find((x) => x.id === session.id)!
    save({ answers: { ...cur.answers, [stepId]: { ...cur.answers[stepId], ...p } } })
  }
  const created = (newIds: string[]) => {
    if (!newIds.length) return
    const cur = useStore.getState().sessions.find((x) => x.id === session.id)!
    save({ created: [...cur.created, ...newIds.filter((x) => !cur.created.includes(x))] })
  }
  const finish = () => save({ completedAt: new Date().toISOString(), step: total })

  return (
    <div className="screen session" style={{ '--c': routine.color } as CSSProperties}>
      <div className="crumbs">
        <Link to="/routines">← Routines</Link>
      </div>
      <header className="session-head">
        <span className="result-icon">{routine.icon}</span>
        <div>
          <h1>{routine.name}</h1>
          <div className="muted small">
            {periodLabel(routine, parseISO(session.period))} · {describeSchedule(routine)}
          </div>
        </div>
      </header>
      <div className="step-dots" role="tablist" aria-label="Steps">
        {routine.steps.map((s, j) => (
          <button
            key={s.id}
            role="tab"
            aria-selected={j === i}
            title={s.title}
            className={'step-dot' + (j === i ? ' cur' : '') + (j < i || finished ? ' past' : '')}
            onClick={() => go(j)}
          />
        ))}
      </div>

      {i >= total ? (
        <Summary routine={routine} session={session} onBack={() => go(Math.max(0, total - 1))} onFinish={finish} />
      ) : (
        <section className="card step-card" key={step.id}>
          <div className="muted small">
            Step {i + 1} of {total}
          </div>
          <h2>{step.title}</h2>
          {step.guidance && <p className="guidance">{step.guidance}</p>}
          <StepBody routine={routine} session={session} step={step} answer={(p) => answer(step.id, p)} onCreated={created} />
          <div className="step-nav">
            <button className="btn ghost" disabled={i === 0} onClick={() => go(i - 1)}>
              ← Back
            </button>
            <button className="btn ghost" onClick={() => nav('/routines')} title="Everything is saved; pick up here later">
              Save &amp; exit
            </button>
            <span className="spacer" />
            <button className="btn primary" onClick={() => go(i + 1)}>
              {i === total - 1 ? 'Review & finish →' : 'Next →'}
            </button>
          </div>
        </section>
      )}
    </div>
  )
}

function StepBody({
  routine,
  session,
  step,
  answer,
  onCreated,
}: {
  routine: Routine
  session: PlanSession
  step: RoutineStep
  answer: (p: Partial<StepAnswer>) => void
  onCreated: (ids: string[]) => void
}) {
  const a = session.answers[step.id] ?? {}
  switch (step.kind) {
    case 'reflect':
      return <textarea className="reflect" rows={5} placeholder="Write here…" value={a.text ?? ''} onChange={(e) => answer({ text: e.target.value })} />
    case 'checklist':
      return (
        <ul className="plain-list checklist">
          {(step.items ?? []).map((it) => {
            const on = a.checked?.includes(it)
            return (
              <li key={it}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={!!on}
                    onChange={() => answer({ checked: on ? a.checked!.filter((x) => x !== it) : [...(a.checked ?? []), it] })}
                  />
                  {it}
                </label>
              </li>
            )
          })}
        </ul>
      )
    case 'lastTime':
      return <LastTime routine={routine} session={session} />
    case 'goals':
      return <GoalsStep routine={routine} answer={a} setAnswer={answer} onCreated={onCreated} />
    case 'review':
      return <ReviewStep routine={routine} step={step} answer={a} setAnswer={answer} onCreated={onCreated} />
  }
}

/* ---------- creating tasks & events from a step ---------- */

/** Open the event editor and report the IDs of events it created. */
function useEventEditor(onCreated: (ids: string[]) => void) {
  const [target, setTarget] = useState<EditTarget | null>(null)
  const before = useRef<Set<string>>(new Set())
  const open = (t: EditTarget) => {
    before.current = new Set(useStore.getState().events.map((e) => e.id))
    setTarget(t)
  }
  const editor = target && (
    <PlanItemEditor
      target={target}
      onClose={() => {
        setTarget(null)
        onCreated(useStore.getState().events.filter((e) => !before.current.has(e.id)).map((e) => e.id))
      }}
    />
  )
  return { open, editor }
}

/** A suggested slot for scheduling during planning: tomorrow (or the period's first day) mid-morning. */
const suggestedStart = () => {
  const d = addDays(new Date(), 1)
  d.setHours(10, 0, 0, 0)
  return d
}

function QuickTask({ routine, linkTo, onCreated, placeholder }: { routine: Routine; linkTo?: string; onCreated: (ids: string[]) => void; placeholder?: string }) {
  const createEntity = useStore((s) => s.createEntity)
  const link = useStore((s) => s.link)
  const [title, setTitle] = useState('')
  const today = () => format(new Date(), 'yyyy-MM-dd')
  // every task is due some day: today unless you pick another
  const [due, setDue] = useState(today)
  const add = () => {
    if (!title.trim()) return
    const space = routine.space ?? useStore.getState().defaultSpace
    const t = createEntity('task', title.trim(), { done: false, due: due || null, priority: 'Normal' }, { space })
    if (linkTo) link(t.id, linkTo)
    onCreated([t.id])
    setTitle('')
    setDue(today())
  }
  return (
    <form
      className="quick-task"
      onSubmit={(e) => {
        e.preventDefault()
        add()
      }}
    >
      <input value={title} placeholder={placeholder ?? 'Add a task…'} onChange={(e) => setTitle(e.target.value)} enterKeyHint="done" />
      <DateButton value={due} onChange={(v) => v && setDue(v)} placeholder="Due" label="Due date" />
      <button className="btn small" disabled={!title.trim()}>
        Add
      </button>
    </form>
  )
}

/* ---------- review ---------- */

function ReviewStep({
  routine,
  step,
  answer,
  setAnswer,
  onCreated,
}: {
  routine: Routine
  step: RoutineStep
  answer: StepAnswer
  setAnswer: (p: Partial<StepAnswer>) => void
  onCreated: (ids: string[]) => void
}) {
  // the list is taken once when the step opens, so acting on an item doesn't make it jump away
  const [items] = useState(() => reviewItems(step.source!, useStore.getState()))
  const [taskFor, setTaskFor] = useState<string | null>(null)
  const ev = useEventEditor(onCreated)
  const handled = new Set(answer.handled ?? [])
  const toggle = (id: string, on = !handled.has(id)) =>
    setAnswer({ handled: on ? [...handled, id] : [...handled].filter((x) => x !== id) })

  if (!items.length) return <Empty>Nothing here right now. 🎉</Empty>
  return (
    <>
      <ul className="review-list">
        {items.map((it) => {
          const done = handled.has(it.id)
          return (
            <li key={it.id} className={done ? 'handled' : ''}>
              <div className="review-row">
                <ReviewLabel item={it} />
                <span className="review-actions">
                  <ItemActions
                    item={it}
                    routine={routine}
                    onHandled={(on) => toggle(it.id, on)}
                    onTask={() => setTaskFor(taskFor === it.id ? null : it.id)}
                    onEvent={() => ev.open(draftTarget(suggestedStart(), 60, it.entity ? [it.entity.id] : []))}
                    onOpen={() => it.event && ev.open(eventTarget(it.event))}
                  />
                  <button className={'btn small ghost done-btn' + (done ? ' on' : '')} onClick={() => toggle(it.id)} title={done ? 'Handled' : 'Mark handled'}>
                    {done ? '✓' : '○'}
                  </button>
                </span>
              </div>
              {taskFor === it.id && (
                <QuickTask
                  routine={routine}
                  linkTo={it.entity?.id}
                  placeholder={it.icon === '🎂' ? `e.g. Buy a gift for ${it.label}` : `Task about ${it.label}…`}
                  onCreated={(ids) => {
                    onCreated(ids)
                    toggle(it.id, true)
                    setTaskFor(null)
                  }}
                />
              )}
            </li>
          )
        })}
      </ul>
      {ev.editor}
    </>
  )
}

function ReviewLabel({ item }: { item: ReviewItem }) {
  const types = useStore((s) => s.types)
  const kinds = useStore((s) => s.eventKinds)
  const icon = item.icon ?? (item.entity ? lookOf(types, item.entity).icon : item.event ? kindOf(kinds, item.event.kind)?.icon : '')
  const body = (
    <>
      {icon && <span aria-hidden>{icon} </span>}
      <b>{item.label}</b>
      {item.sub && <span className="muted small"> · {item.sub}</span>}
    </>
  )
  const to = item.entity ? `/entities/${item.entity.id}` : item.task ? `/entities/${item.task.id}` : null
  return <span className="review-label">{to ? <Link to={to}>{body}</Link> : body}</span>
}

function ItemActions({
  item,
  onHandled,
  onTask,
  onEvent,
  onOpen,
}: {
  item: ReviewItem
  routine: Routine
  onHandled: (on: boolean) => void
  onTask: () => void
  onEvent: () => void
  onOpen: () => void
}) {
  const upsertEvent = useStore((s) => s.upsertEvent)
  const updateEntity = useStore((s) => s.updateEntity)
  const toggleTask = useStore((s) => s.toggleTask)
  const deleteEntity = useStore((s) => s.deleteEntity)
  const kinds = useStore((s) => s.eventKinds)
  const live = useStore((s) => (item.event ? allOccurrences(s.events).find((e) => e.id === item.event!.id) : undefined))
  const task = useStore((s) => (item.task ? s.entities.find((e) => e.id === item.task!.id) : undefined))

  if (item.event && live) {
    const st = eventStatus(live, kinds)
    if (st === 'awaiting' || live.outcome)
      return (
        <>
          {live.outcome ? (
            <span className="muted small">{OUTCOME_LABEL[st]}</span>
          ) : (
            <>
              <button className="btn small" onClick={() => (upsertEvent({ ...live, outcome: 'happened' }), onHandled(true))}>
                ✅
              </button>
              <button className="btn small ghost" onClick={() => (upsertEvent({ ...live, outcome: 'missed' }), onHandled(true))} title="Didn't happen">
                ✕
              </button>
            </>
          )}
        </>
      )
    return (
      <button className="btn small ghost" onClick={onOpen}>
        Open
      </button>
    )
  }
  if (item.task) {
    if (!task) return <span className="muted small">Dropped</span>
    if (task.fields.done) return <span className="muted small">Done ✓</span>
    return (
      <>
        <button className="btn small" onClick={() => (toggleTask(task.id), onHandled(true))} title="Done">
          ✓ Done
        </button>
        <DateButton
          value={String(task.fields.due ?? '')}
          placeholder="Plan"
          label={`Reschedule ${task.title}`}
          onChange={(v) => {
            updateEntity(task.id, { fields: { ...task.fields, due: v || null, start: null, duration: null } })
            if (v) onHandled(true)
          }}
        />
        <button
          className="btn small ghost"
          title="Drop"
          onClick={() => {
            if (confirm(`Drop “${task.title}”?`)) {
              deleteEntity(task.id)
              onHandled(true)
            }
          }}
        >
          🗑
        </button>
      </>
    )
  }
  return (
    <>
      <button className="btn small" onClick={onTask}>
        ＋ Task
      </button>
      <button className="btn small" onClick={onEvent}>
        ＋ Event
      </button>
    </>
  )
}

/* ---------- goals ---------- */

function GoalsStep({
  routine,
  answer,
  setAnswer,
  onCreated,
}: {
  routine: Routine
  answer: StepAnswer
  setAnswer: (p: Partial<StepAnswer>) => void
  onCreated: (ids: string[]) => void
}) {
  const s = useStore()
  const goals = s.entities.filter((e) => e.typeId === 'goal' && !e.archived)
  const ev = useEventEditor(onCreated)
  const [taskFor, setTaskFor] = useState<string | null>(null)
  const ctx = { links: s.links, events: s.events, entities: s.entities, goalLogs: s.goalLogs, eventKinds: s.eventKinds }
  if (!goals.length)
    return (
      <Empty>
        No goals yet. <Link to="/goals">Add one</Link> and it will show up here.
      </Empty>
    )
  return (
    <>
      <ul className="review-list goals-step">
        {goals.map((g) => {
          const st = goalStats(g, ctx)
          const cfg = goalConfig(g)
          const scheduled = st.scheduled
          const eventBased = cfg.source === 'events' || cfg.source === 'kind'
          const short = Math.max(0, cfg.target - st.current - scheduled)
          const kind = cfg.source === 'kind' ? s.eventKinds.find((k) => k.id === cfg.kindId) : undefined
          const fmt = (n: number) => (Number.isInteger(n) ? n : n.toFixed(1))
          const look = lookOf(s.types, g)
          return (
            <li key={g.id}>
              <div className="review-row">
                <span className="review-label">
                  <Link to={`/entities/${g.id}`}>
                    {look.icon} <b>{g.title}</b>
                  </Link>
                  <span className="muted small">
                    {' '}
                    · {fmt(st.current)} done{eventBased ? ` · ${fmt(scheduled)} scheduled` : ''} of {fmt(cfg.target)} {cfg.unit} {goalPeriodLabel(cfg.period)}
                  </span>
                  {eventBased && cfg.period !== 'total' && (
                    <span className={'goal-gap small' + (short ? ' short' : ' ok')}>
                      {short ? `Plan ${fmt(short)} more${kind && cfg.measure === 'count' ? ` ${kind.name.toLowerCase()}${short === 1 ? '' : 's'}` : ` ${short === 1 ? cfg.unit.replace(/s$/, '') : cfg.unit}`}` : 'On track if the plan holds ✓'}
                    </span>
                  )}
                  <span className="goal-bar" style={{ '--c': look.color } as CSSProperties}>
                    <i style={{ width: `${Math.round(st.pct * 100)}%` }} />
                  </span>
                </span>
                <span className="review-actions">
                  <button className="btn small" onClick={() => setTaskFor(taskFor === g.id ? null : g.id)}>
                    ＋ Task
                  </button>
                  <button
                    className="btn small"
                    onClick={() =>
                      ev.open({
                        ...draftTarget(suggestedStart(), 60, cfg.source === 'kind' ? [] : [g.id]),
                        ...(kind ? { eventKind: kind.id, allowKindSwitch: false } : {}),
                      })
                    }
                  >
                    ＋ Schedule
                  </button>
                </span>
              </div>
              <input
                className="goal-plan"
                placeholder={`Plan for ${goalPeriodLabel(cfg.period)}…`}
                value={answer.notes?.[g.id] ?? ''}
                onChange={(e) => setAnswer({ notes: { ...answer.notes, [g.id]: e.target.value } })}
              />
              {taskFor === g.id && (
                <QuickTask
                  routine={routine}
                  linkTo={g.id}
                  onCreated={(ids) => {
                    onCreated(ids)
                    setTaskFor(null)
                  }}
                />
              )}
            </li>
          )
        })}
      </ul>
      {ev.editor}
    </>
  )
}

/* ---------- last time & summary ---------- */

function Planned({ ids }: { ids: string[] }) {
  const s = useStore()
  const rows = ids
    .map((id) => {
      const t = s.entities.find((e) => e.id === id)
      if (t) return { id, label: t.title, state: t.fields.done ? '✅ done' : 'open', ok: !!t.fields.done, icon: '📋', to: `/entities/${id}` }
      const e = allOccurrences(s.events).find((x) => x.id === id)
      if (e) {
        const st = eventStatus(e, s.eventKinds)
        return {
          id,
          label: e.title,
          state: st === 'happened' ? '✅ happened' : st === 'upcoming' ? `planned ${format(new Date(e.start), 'EEE MMM d')}` : OUTCOME_LABEL[st].toLowerCase(),
          ok: st === 'happened',
          icon: kindOf(s.eventKinds, e.kind)?.icon ?? '🗓',
          to: null,
        }
      }
      return { id, label: '(deleted)', state: 'dropped', ok: false, icon: '·', to: null }
    })
  if (!rows.length) return <p className="muted">Nothing was added.</p>
  const ok = rows.filter((r) => r.ok).length
  return (
    <>
      <p className="muted small">
        {ok} of {rows.length} done
      </p>
      <ul className="plain-list planned-list">
        {rows.map((r) => (
          <li key={r.id} className={r.ok ? 'ok' : ''}>
            <span aria-hidden>{r.icon}</span> {r.to ? <Link to={r.to}>{r.label}</Link> : r.label} <span className="muted small">· {r.state}</span>
          </li>
        ))}
      </ul>
    </>
  )
}

function LastTime({ routine, session }: { routine: Routine; session: PlanSession }) {
  const sessions = useStore((s) => s.sessions)
  const prev = useMemo(() => previousSession(routine, sessions, session.period), [routine, sessions, session.period])
  if (!prev) return <Empty>This is your first {routine.name.toLowerCase()}. Next time, this step shows how this plan went.</Empty>
  const reflections = routine.steps.filter((st) => st.kind === 'reflect' && prev.answers[st.id]?.text)
  return (
    <>
      <p className="muted small">{periodLabel(routine, parseISO(prev.period))}</p>
      {reflections.map((st) => (
        <blockquote key={st.id} className="last-said">
          <span className="muted small">{st.title}</span>
          <span className="pre">{prev.answers[st.id]!.text}</span>
        </blockquote>
      ))}
      <Planned ids={prev.created} />
    </>
  )
}

function Summary({ routine, session, onBack, onFinish }: { routine: Routine; session: PlanSession; onBack: () => void; onFinish: () => void }) {
  const done = !!session.completedAt
  return (
    <section className="card step-card">
      <h2>{done ? '✅ Planned' : 'Review & finish'}</h2>
      <p className="muted">
        {done
          ? `Finished ${format(new Date(session.completedAt!), 'EEE MMM d, h:mm a')}. You can still go back to any step.`
          : 'Here’s what this session added. Finish to file it; next time, “Last time” will show how it went.'}
      </p>
      <Planned ids={session.created} />
      {routine.steps
        .filter((st) => st.kind === 'reflect' && session.answers[st.id]?.text)
        .map((st) => (
          <blockquote key={st.id} className="last-said">
            <span className="muted small">{st.title}</span>
            <span className="pre">{session.answers[st.id]!.text}</span>
          </blockquote>
        ))}
      <div className="step-nav">
        <button className="btn ghost" onClick={onBack}>
          ← Back
        </button>
        <span className="spacer" />
        {done ? (
          <Link className="btn primary" to="/">
            To the planner
          </Link>
        ) : (
          <button className="btn primary" onClick={onFinish}>
            Finish
          </button>
        )}
      </div>
    </section>
  )
}
