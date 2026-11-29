import { TagList } from './Tags'
import { useMemo, useState, useId } from 'react'
import { Link } from 'react-router-dom'
import { goalStats, periodLabel } from '../lib/goals'
import { lookOf, spaceOf, useStore, typeOf } from '../store'
import { isCheckinKind } from '../lib/checkins'
import type { Entity } from '../types'

export function useGoalStats(goal: Entity) {
  const links = useStore((s) => s.links)
  const events = useStore((s) => s.events)
  const entities = useStore((s) => s.entities)
  const eventKinds = useStore((s) => s.eventKinds)
  return useMemo(
    () => goalStats(goal, { links, events, entities, eventKinds }),
    [goal, links, events, entities, eventKinds],
  )
}

function Ring({ pct, planned = pct, color }: { pct: number; planned?: number; color: string }) {
  const r = 34
  const c = 2 * Math.PI * r
  const id = useId()
  // the planned part: a dotted arc from where progress ends to where it would be if the plan holds
  const seg = Math.max(0, planned - pct) * c
  return (
    <svg viewBox="0 0 80 80" className="ring" aria-hidden>
      <circle cx="40" cy="40" r={r} className="ring-track" />
      {seg > 0.5 && (
        <>
          <mask id={id}>
            <circle cx="40" cy="40" r={r} fill="none" stroke="#fff" strokeWidth="10" strokeDasharray={`${seg} ${c}`} strokeDashoffset={-pct * c} />
          </mask>
          <circle cx="40" cy="40" r={r} className="ring-planned" style={{ stroke: color }} mask={`url(#${id})`} />
        </>
      )}
      <circle
        cx="40"
        cy="40"
        r={r}
        className="ring-fill"
        style={{ stroke: color, strokeDasharray: c, strokeDashoffset: c * (1 - pct) }}
      />
    </svg>
  )
}

function Bars({ history, target, color, planned = 0 }: { history: ReturnType<typeof goalStats>['history']; target: number; color: string; planned?: number }) {
  // a little headroom so the target line never sits on the heading
  const max = Math.max(target, ...history.map((h) => h.value + (h.current ? planned : 0)), 1) * 1.1
  return (
    <div className="bars">
      <div className="bars-target" style={{ bottom: `${(target / max) * 100}%` }} title={`Target ${target}`} />
      {history.map((h, i) => (
        <div key={i} className="bar-col" title={`${h.label}: ${h.value}`}>
          {h.current && planned > 0 && (
            <div
              className={'bar-planned' + (target && h.value + planned >= target ? ' meets' : '')}
              style={{ height: `${(planned / max) * 100}%`, borderColor: color }}
              title={`${planned} scheduled`}
            />
          )}
          <div
            className={'bar' + (h.current ? ' current' : '')}
            style={{ height: `${(h.value / max) * 100}%`, background: h.met ? color : undefined }}
          />
          <span className="bar-label">{h.label}</span>
        </div>
      ))}
    </div>
  )
}

export function GoalWidget({ goal, hideHead }: { goal: Entity; hideHead?: boolean }) {
  const stats = useGoalStats(goal)
  const checkIn = useStore((s) => s.checkIn)
  const [amt, setAmt] = useState('')
  const { cfg } = stats
  const types = useStore((s) => s.types)
  const look = lookOf(types, goal)
  const kinds = useStore((s) => s.eventKinds)
  const k = kinds.find((x) => x.id === cfg.kindId)
  const kindLabel = k ? `${k.icon} ${k.name}${cfg.measure !== 'count' ? ` · ${k.fields.find((f) => f.key === cfg.measure)?.label.toLowerCase() ?? ''}` : ''}` : 'Events'
  const color = look.color
  const fmt = (n: number) => (Number.isInteger(n) ? n : n.toFixed(1))
  const met = stats.current >= cfg.target
  // scheduled events still ahead this period: shown dotted
  const plannedPct = Math.min(1, (stats.current + stats.scheduled) / cfg.target)
  const willMeet = !met && stats.scheduled > 0 && stats.current + stats.scheduled >= cfg.target

  const ck = cfg.source === 'kind' && !!k?.checkin
  const quick = cfg.measure === 'count' || cfg.target <= 10 ? 1 : Math.max(1, Math.round(cfg.target / 10))
  const log = (v: number) => checkIn(cfg.kindId, { value: v, field: cfg.measure === 'count' ? undefined : cfg.measure, space: spaceOf(goal) })

  return (
    <div className={'goal-widget' + (met ? ' met' : '')} style={{ ['--gc' as string]: color }}>
      {!hideHead && <div className="gw-head">
        <Link to={`/entities/${goal.id}`} className="gw-title">
          {look.icon} {goal.title}
        </Link>
        <TagList value={goal.fields.tags} small max={2} />
      </div>}

      {cfg.widget === 'streak' ? (
        <div className="gw-streak">
          <div className="streak-num">
            {stats.streak}
            <span>🔥</span>
          </div>
          <div className="muted small">
            {cfg.period === 'day' ? 'day' : cfg.period} streak · {fmt(stats.current)}/{fmt(cfg.target)} {cfg.unit}{' '}
            {periodLabel(cfg.period)}
          </div>
          <div className="dots">
            {stats.history.map((h, i) => (
              <span
              key={i}
              className={'dot' + (h.met ? ' met' : '') + (h.current ? ' current' : '') + (h.current && !h.met && willMeet ? ' planned' : '')}
              title={`${h.label}: ${h.value}${h.current && stats.scheduled ? ` (+${stats.scheduled} scheduled)` : ''}`}
              style={h.current && !h.met && willMeet ? { borderColor: color } : undefined}
            />
            ))}
          </div>
        </div>
      ) : cfg.widget === 'chart' ? (
        <div className="gw-chart">
          <div className="gw-big">
            <strong>{fmt(stats.current)}</strong> / {fmt(cfg.target)} {cfg.unit}
            <span className="muted small"> {periodLabel(cfg.period)}</span>
          </div>
          <Bars history={stats.history} target={cfg.period === 'total' ? 0 : cfg.target} color={color} planned={stats.scheduled} />
        </div>
      ) : (
        <div className="gw-progress">
          <div className="ring-wrap">
            <Ring pct={stats.pct} planned={plannedPct} color={color} />
            <div className="ring-text">{Math.round(stats.pct * 100)}%</div>
          </div>
          <div>
            <div className="gw-big">
              <strong>{fmt(stats.current)}</strong> / {fmt(cfg.target)} {cfg.unit}
            </div>
            {stats.scheduled > 0 && (
              <div className={'gw-planned small' + (willMeet ? ' meets' : '')}>
                +{fmt(stats.scheduled)} planned{willMeet ? ' · on track' : ''}
              </div>
            )}
            <div className="muted small">
              {periodLabel(cfg.period)}
              {stats.streak > 1 && ` · ${stats.streak} ${cfg.period} streak 🔥`}
            </div>
          </div>
        </div>
      )}

      <div className="gw-foot">
        {ck ? (
          <form
            className="log-form"
            onSubmit={(e) => {
              e.preventDefault()
              const v = Number(amt || quick)
              if (v) log(v)
              setAmt('')
            }}
          >
            <button type="button" className="btn small" onClick={() => log(quick)}>
              +{quick}
            </button>
            <input
              type="number"
              step="any"
              placeholder={cfg.unit || 'amount'}
              value={amt}
              onChange={(e) => setAmt(e.target.value)}
            />
            <button className="btn small primary">Log</button>
          </form>
        ) : cfg.source === 'events' || cfg.source === 'kind' ? (
          <span className="muted small">
            {cfg.source === 'kind' ? `Counts ${kindLabel} events that happened` : 'Events that happened, linked to this goal or its links'}
            {stats.scheduled > 0 && ` · ${fmt(stats.scheduled)} more scheduled`}
          </span>
        ) : cfg.source === 'records' ? (
          <span className="muted small">New {typeOf(types, cfg.recordType).plural.toLowerCase()} you add (imports don’t count)</span>
        ) : (
          <span className="muted small">
            Counts completed linked tasks{stats.linkedTaskCount !== undefined && ` (${stats.linkedTaskCount} linked)`}
          </span>
        )}
      </div>
    </div>
  )
}

/**
 * A goal on the dashboard: small enough for two across on a phone (four on screen at once). The
 * widget's essentials only: the ring, streak or bars with the numbers, and a one-tap check-in for
 * manual goals. The full widget (other amounts, how it counts) is on the goal's page.
 */
export function GoalTile({ goal }: { goal: Entity }) {
  const stats = useGoalStats(goal)
  const checkIn = useStore((s) => s.checkIn)
  const kinds = useStore((s) => s.eventKinds)
  const types = useStore((s) => s.types)
  const { cfg } = stats
  const ck = cfg.source === 'kind' && isCheckinKind(kinds, cfg.kindId)
  const look = lookOf(types, goal)
  const color = look.color
  const fmt = (n: number) => (Number.isInteger(n) ? n : n.toFixed(1))
  const met = stats.current >= cfg.target
  const plannedPct = Math.min(1, (stats.current + stats.scheduled) / cfg.target)
  const willMeet = !met && stats.scheduled > 0 && stats.current + stats.scheduled >= cfg.target
  const quick = cfg.measure === 'count' || cfg.target <= 10 ? 1 : Math.max(1, Math.round(cfg.target / 10))
  const amount = (
    <span className="gt-amount">
      <strong>{fmt(stats.current)}</strong>/{fmt(cfg.target)}
      {cfg.unit ? ` ${cfg.unit}` : ''}
    </span>
  )
  const recent = stats.history.slice(-7)
  return (
    <div className={'goal-tile' + (met ? ' met' : '')} style={{ ['--gc' as string]: color }}>
      <Link to={`/entities/${goal.id}`} className="gt-title">
        <span aria-hidden>{look.icon}</span> {goal.title}
      </Link>
      {cfg.widget === 'streak' ? (
        <div className="gt-body">
          <div className="gt-streak">
            {stats.streak}
            <span aria-hidden>🔥</span>
          </div>
          <div className="dots gt-dots">
            {recent.map((h, i) => (
              <span key={i} className={'dot' + (h.met ? ' met' : '') + (h.current ? ' current' : '')} title={`${h.label}: ${h.value}`} />
            ))}
          </div>
        </div>
      ) : cfg.widget === 'chart' ? (
        <div className="gt-body gt-chart">
          <Bars history={recent} target={cfg.period === 'total' ? 0 : cfg.target} color={color} planned={stats.scheduled} />
        </div>
      ) : (
        <div className="gt-body">
          <div className="ring-wrap gt-ring">
            <Ring pct={stats.pct} planned={plannedPct} color={color} />
            <div className="ring-text">{Math.round(stats.pct * 100)}%</div>
          </div>
        </div>
      )}
      <div className="gt-numbers">
        {amount}
        <span className="muted small">
          {periodLabel(cfg.period)}
          {stats.scheduled > 0 && <span className={'gw-planned' + (willMeet ? ' meets' : '')}> · +{fmt(stats.scheduled)} planned</span>}
        </span>
      </div>
      {ck && (
        <button
          className="btn small gt-log"
          onClick={() => checkIn(cfg.kindId, { value: quick, field: cfg.measure === 'count' ? undefined : cfg.measure, space: spaceOf(goal) })}
          aria-label={`Log ${quick} ${cfg.unit || ''} for ${goal.title}`}
        >
          +{quick}
          {quick !== 1 && cfg.unit ? ` ${cfg.unit}` : ''}
        </button>
      )}
    </div>
  )
}
