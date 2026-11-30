import { useState } from 'react'
import { logReach, useReach } from '../lib/reach'
import { useStore } from '../store'
import { Modal } from './ui'

/** Back from a call, text or email: "Did you reach Sam?" A yes logs it as a reach-out with them. */
export function ReachPrompt() {
  const asking = useReach((s) => s.asking)
  const close = useReach((s) => s.close)
  const person = useStore((s) => s.entities.find((e) => e.id === asking?.entityId))
  const [note, setNote] = useState('')
  if (!asking || !person) return null
  const name = person.title.split(' ')[0] || person.title
  const done = (how?: 'talked' | 'message' | 'sent') => {
    if (how) logReach(asking, how, note)
    setNote('')
    close()
  }
  const call = asking.channel === 'call'
  return (
    <Modal
      title={call ? `Did you reach ${name}?` : asking.channel === 'text' ? `Did you text ${name}?` : `Did you email ${name}?`}
      onClose={() => done()}
      footer={
        <div className="reach-answers">
          {call ? (
            <>
              <button className="btn primary" onClick={() => done('talked')}>
                📞 We talked
              </button>
              <button className="btn" onClick={() => done('message')}>
                Left a message
              </button>
              <button className="btn ghost" onClick={() => done()}>
                Didn’t connect
              </button>
            </>
          ) : (
            <>
              <button className="btn primary" onClick={() => done('sent')}>
                {asking.channel === 'text' ? '💬 Yes, I texted' : '✉️ Yes, I emailed'}
              </button>
              <button className="btn ghost" onClick={() => done()}>
                No
              </button>
            </>
          )}
        </div>
      }
    >
      <p className="muted small" style={{ marginTop: 0 }}>
        Logged on {name}’s timeline as keeping in touch.
      </p>
      <input placeholder="What about? (optional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="What about" />
    </Modal>
  )
}
