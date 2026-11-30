import { format } from 'date-fns'
import { useStore } from '../store'
import { draftTarget, type EditTarget } from './EventEditor'

/**
 * What can be put at a moment: timed things at that time first, then things for the whole day, then
 * events of each kind (pre-filled). The planner's tap-a-slot menu and a routine's Scheduling step
 * both offer these. `kindIds` limits the kinds (all when undefined).
 */
export function AddOptions({
  start,
  kindIds,
  onPick,
  onNote,
}: {
  start: Date
  kindIds?: string[]
  onPick: (t: EditTarget) => void
  onNote: (at: Date) => void
}) {
  // check-in kinds are logged, not scheduled
  const kinds = useStore((s) => s.eventKinds).filter((k) => !k.checkin && (!kindIds || kindIds.includes(k.id)))
  const s = start
  const dayStart = new Date(s)
  dayStart.setHours(0, 0, 0, 0)
  const time = format(s, 'h:mm a')
  const item = (icon: string, label: string, run: () => void, sub?: string) => (
    <button type="button" className="menu-item" onClick={run}>
      <span>
        <span aria-hidden className="slot-icon">
          {icon}
        </span>
        {label}
      </span>
      {sub && <span className="muted small">{sub}</span>}
    </button>
  )
  const pick = (t: EditTarget) => () => onPick(t)
  return (
    <>
      {item('🗓', 'Event', pick(draftTarget(s, 60, [], 'event')), time)}
      {item('📋', 'Task', pick(draftTarget(s, 30, [], 'task')), time)}
      {item('📝', 'Note', () => onNote(s), time)}
      <div className="slot-sep" />
      {item('☀️', 'All-day event', pick({ ...draftTarget(dayStart, 60 * 24, [], 'event'), allDay: true }))}
      {item('📝', 'Task for the day', pick({ ...draftTarget(dayStart, 30, [], 'task'), anyTime: true }), 'any time')}
      {kinds.length > 0 && (
        <>
          <div className="slot-sep" />
          <div className="slot-head muted small">By kind</div>
          {kinds.map((k) => (
            <div key={k.id}>{item(k.icon, k.name, pick({ ...draftTarget(s, 60, [], 'event'), eventKind: k.id, allowKindSwitch: false }), time)}</div>
          ))}
        </>
      )}
    </>
  )
}
