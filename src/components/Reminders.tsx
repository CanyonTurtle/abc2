import { reminderLabel } from '../lib/calendarSync'

export const REMINDER_PRESETS = [0, 5, 10, 15, 30, 60, 120, 1440, 2880, 10080]

/**
 * Edit reminders. `value` undefined = "follow the default" (shown and marked as default);
 * any edit stores an explicit list; an empty list means no reminders.
 * Pass no `defaultValue` to edit a default itself.
 */
export function ReminderPicker({
  value,
  defaultValue,
  onChange,
  mode = 'timed',
  allDayTime,
  title = '🔔 Reminders',
}: {
  value: number[] | undefined
  defaultValue?: number[]
  onChange: (v: number[] | undefined) => void
  mode?: 'timed' | 'anyTime' | 'allDay'
  allDayTime?: string
  title?: string
}) {
  const current = value ?? defaultValue ?? []
  const usingDefault = value === undefined && !!defaultValue
  const set = (v: number[]) => onChange([...new Set(v)].sort((a, b) => b - a))
  const label = (m: number) => reminderLabel(m, mode, allDayTime)
  return (
    <div className="reminders">
      <div className="label row between">
        <span>{title}</span>
        {!usingDefault && defaultValue && (
          <button type="button" className="link-btn small" onClick={() => onChange(undefined)}>
            Use default
          </button>
        )}
      </div>
      <div className="chips">
        {current.map((m) => (
          <span key={m} className={'chip reminder-chip' + (usingDefault ? ' is-default' : '')}>
            <span>{label(m)}</span>
            <button type="button" className="chip-x" aria-label={`Remove reminder: ${label(m)}`} onClick={() => set(current.filter((x) => x !== m))}>
              ✕
            </button>
          </span>
        ))}
        {current.length === 0 && <span className="muted small">No reminders</span>}
        {usingDefault && current.length > 0 && <span className="muted small">(default)</span>}
      </div>
      <select aria-label="Add reminder" value="" onChange={(e) => e.target.value !== '' && set([...current, Number(e.target.value)])}>
        <option value="">＋ Add reminder…</option>
        {REMINDER_PRESETS.filter((m) => !current.includes(m)).map((m) => (
          <option key={m} value={m}>
            {label(m)}
          </option>
        ))}
      </select>
    </div>
  )
}
