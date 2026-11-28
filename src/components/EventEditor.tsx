import { format } from 'date-fns'
import { useState } from 'react'
import { uid, useStore } from '../store'
import type { CalEvent } from '../types'
import { EntityChip, EntityPicker, Modal } from './ui'

export function newEventDraft(start: Date, minutes = 60, entityIds: string[] = []): CalEvent {
  const end = new Date(start.getTime() + minutes * 60000)
  return { id: uid(), title: '', start: start.toISOString(), end: end.toISOString(), entityIds }
}

const dateStr = (iso: string) => format(new Date(iso), 'yyyy-MM-dd')
const timeStr = (iso: string) => format(new Date(iso), 'HH:mm')
const combine = (d: string, t: string) => new Date(`${d}T${t || '00:00'}`).toISOString()

export function EventEditor({ event, onClose }: { event: CalEvent; onClose: () => void }) {
  const exists = useStore((s) => s.events.some((e) => e.id === event.id))
  const upsert = useStore((s) => s.upsertEvent)
  const del = useStore((s) => s.deleteEvent)
  const entities = useStore((s) => s.entities)
  const [ev, setEv] = useState<CalEvent>(event)
  const [date, setDate] = useState(dateStr(event.start))
  const [startT, setStartT] = useState(timeStr(event.start))
  const [endT, setEndT] = useState(timeStr(event.end))

  const save = () => {
    const start = ev.allDay ? combine(date, '00:00') : combine(date, startT)
    let end = ev.allDay ? combine(date, '23:59') : combine(date, endT)
    if (new Date(end) <= new Date(start)) end = new Date(new Date(start).getTime() + 30 * 60000).toISOString()
    const first = entities.find((e) => e.id === ev.entityIds[0])
    const title = ev.title.trim() || (first ? `Time with ${first.title}` : 'Untitled event')
    upsert({ ...ev, title, start, end })
    onClose()
  }

  const linked = ev.entityIds
    .map((id) => entities.find((e) => e.id === id))
    .filter((e): e is NonNullable<typeof e> => !!e)

  return (
    <Modal
      title={exists ? 'Edit event' : 'New event'}
      onClose={onClose}
      footer={
        <>
          {exists && (
            <button
              className="btn danger ghost"
              onClick={() => {
                if (confirm('Delete this event?')) {
                  del(ev.id)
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
          <button className="btn primary" onClick={save}>
            Save
          </button>
        </>
      }
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <input
          className="title-input"
          autoFocus
          placeholder="What's happening?"
          value={ev.title}
          onChange={(e) => setEv({ ...ev, title: e.target.value })}
        />
        <div className="row wrap">
          <label>
            Date
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          {!ev.allDay && (
            <>
              <label>
                Start
                <input type="time" value={startT} onChange={(e) => setStartT(e.target.value)} />
              </label>
              <label>
                End
                <input type="time" value={endT} onChange={(e) => setEndT(e.target.value)} />
              </label>
            </>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={!!ev.allDay}
              onChange={(e) => setEv({ ...ev, allDay: e.target.checked })}
            />
            All day
          </label>
        </div>
        <label>
          Location
          <input value={ev.location ?? ''} onChange={(e) => setEv({ ...ev, location: e.target.value })} />
        </label>
        <label>
          Notes
          <textarea
            rows={3}
            value={ev.description ?? ''}
            onChange={(e) => setEv({ ...ev, description: e.target.value })}
          />
        </label>
        <div className="field-block">
          <div className="label">Linked to</div>
          <div className="chips">
            {linked.map((e) => (
              <EntityChip
                key={e.id}
                entity={e}
                noLink
                onRemove={() => setEv({ ...ev, entityIds: ev.entityIds.filter((x) => x !== e.id) })}
              />
            ))}
          </div>
          <EntityPicker
            exclude={ev.entityIds}
            onPick={(id) => setEv((cur) => ({ ...cur, entityIds: [...cur.entityIds, id] }))}
          />
        </div>
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}
