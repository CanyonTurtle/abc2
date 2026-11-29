import { useState } from 'react'
import { describeRepeat, presetLabels, presetOf, presetRule, WEEKDAY_SHORT, type RepeatPreset } from '../lib/repeat'
import type { Repeat, RepeatEvery } from '../types'
import { Modal } from './ui'

/** "Doesn't repeat / Every day / … / Custom…", with the custom rule's details when chosen. */
export function RepeatPicker({ value, first, onChange, required }: { value: Repeat | undefined; first: Date; onChange: (r: Repeat | undefined) => void; /** no "Doesn't repeat" (routines) */ required?: boolean }) {
  const preset = presetOf(value, first)
  const [custom, setCustom] = useState(preset === 'custom')
  const shown: RepeatPreset = custom ? 'custom' : preset
  const set = (patch: Partial<Repeat>) => onChange({ ...(value ?? { every: 'week', interval: 1 }), ...patch })
  const ends = value?.until ? 'until' : value?.count ? 'count' : 'never'
  return (
    <div className="repeat-picker">
      <label>
        Repeat
        <select
          value={shown}
          onChange={(e) => {
            const p = e.target.value as RepeatPreset
            setCustom(p === 'custom')
            onChange(p === 'custom' ? (value ?? presetRule('custom', first)) : presetRule(p, first))
          }}
        >
          {presetLabels(first).filter((o) => !(required && o.v === 'none')).map((o) => (
            <option key={o.v} value={o.v}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      {shown === 'custom' && value && (
        <div className="repeat-custom">
          <div className="row wrap repeat-every">
            <span>Every</span>
            <input
              type="number"
              min={1}
              max={99}
              inputMode="numeric"
              aria-label="Interval"
              value={value.interval}
              onChange={(e) => set({ interval: Math.max(1, Math.min(99, Number(e.target.value) || 1)) })}
            />
            <select
              aria-label="Unit"
              value={value.every}
              onChange={(e) => {
                const every = e.target.value as RepeatEvery
                set({ every, days: every === 'week' ? [first.getDay()] : undefined, monthDay: every === 'month' ? first.getDate() : undefined })
              }}
            >
              {(['day', 'week', 'month', 'year'] as const).map((u) => (
                <option key={u} value={u}>
                  {u}
                  {value.interval > 1 ? 's' : ''}
                </option>
              ))}
            </select>
          </div>
          {value.every === 'week' && (
            <div className="weekday-pick" role="group" aria-label="On">
              {WEEKDAY_SHORT.map((d, i) => {
                const days = value.days?.length ? value.days : [first.getDay()]
                const on = days.includes(i)
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    className={'wd' + (on ? ' sel' : '')}
                    onClick={() => {
                      const next = on ? days.filter((x) => x !== i) : [...days, i]
                      if (next.length) set({ days: next.sort((a, b) => a - b) })
                    }}
                  >
                    {d.slice(0, 2)}
                  </button>
                )
              })}
            </div>
          )}
          <div className="row wrap repeat-ends">
            <span>Ends</span>
            <select
              aria-label="Ends"
              value={ends}
              onChange={(e) => {
                const v = e.target.value
                if (v === 'never') set({ until: undefined, count: undefined })
                if (v === 'until') {
                  const d = new Date(first)
                  d.setMonth(d.getMonth() + 3)
                  set({ until: d.toISOString().slice(0, 10), count: undefined })
                }
                if (v === 'count') set({ count: 10, until: undefined })
              }}
            >
              <option value="never">Never</option>
              <option value="until">On a date</option>
              <option value="count">After a number of times</option>
            </select>
            {ends === 'until' && (
              <input type="date" aria-label="Last date" value={value.until} min={first.toISOString().slice(0, 10)} onChange={(e) => e.target.value && set({ until: e.target.value })} />
            )}
            {ends === 'count' && (
              <input
                type="number"
                min={1}
                max={999}
                inputMode="numeric"
                aria-label="Times"
                value={value.count}
                onChange={(e) => set({ count: Math.max(1, Math.min(999, Number(e.target.value) || 1)) })}
              />
            )}
          </div>
        </div>
      )}
      {value && <div className="muted small repeat-summary">↻ {describeRepeat(value, first)}</div>}
    </div>
  )
}

export type Scope = 'this' | 'future' | 'all'

/** "This event / This and following events (/ All events)": which occurrences a change applies to. */
export function ScopeChoice({
  title,
  noun = 'event',
  verb = 'Change',
  all,
  danger,
  onPick,
  onCancel,
}: {
  title: string
  noun?: 'event' | 'task'
  verb?: string
  /** offer "All events" too (deleting) */
  all?: boolean
  danger?: boolean
  onPick: (s: Scope) => void
  onCancel: () => void
}) {
  const plural = noun === 'task' ? 'tasks' : 'events'
  const opts: [Scope, string, string][] = [
    ['this', `This ${noun}`, noun === 'task' ? 'Only this one; the ones after keep their time' : 'Only this occurrence'],
    ['future', `This and following ${plural}`, 'This one and every one after it'],
    ...(all ? ([['all', `All ${plural}`, 'The whole series, past ones too']] as [Scope, string, string][]) : []),
  ]
  return (
    <Modal title={title} onClose={onCancel}>
      <ul className="menu-list action-sheet scope-choice">
        {opts.map(([v, label, hint]) => (
          <li key={v}>
            <button className={'menu-item' + (danger ? ' danger' : '')} onClick={() => onPick(v)}>
              <span className="action-text">
                <span>
                  {verb} {label.charAt(0).toLowerCase() + label.slice(1)}
                </span>
                <span className="muted small">{hint}</span>
              </span>
            </button>
          </li>
        ))}
        <li>
          <button className="menu-item" onClick={onCancel}>
            <span className="action-text">
              <span>Cancel</span>
            </span>
          </button>
        </li>
      </ul>
    </Modal>
  )
}
