import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { summaryLines, summaryText, useDebrief } from '../lib/debrief'
import { useStore } from '../store'
import { Modal } from './ui'

/**
 * What other devices and people changed, after a sync brought it in: a popup when you've just come
 * back to the app ("While you were away"), a toast while you're using it. See src/lib/debrief.ts.
 */
export function SyncDebrief() {
  const shown = useDebrief((s) => s.shown)
  const dismiss = useDebrief((s) => s.dismiss)
  const types = useStore((s) => s.types)
  // a toast fades on its own
  useEffect(() => {
    if (shown?.mode !== 'toast') return
    const t = setTimeout(dismiss, 7000)
    return () => clearTimeout(t)
  }, [shown, dismiss])
  if (!shown) return null
  const from = shown.counts.from.join(', ')
  if (shown.mode === 'toast')
    return (
      <div className="toast debrief-toast" role="status">
        <span>
          <b>Updated{from ? ` from ${from}` : ''}:</b> {summaryText(shown.counts, types)}
        </span>
        <button className="icon-btn" onClick={dismiss} aria-label="Dismiss">
          ✕
        </button>
      </div>
    )
  const lines = summaryLines(shown.counts, types)
  return (
    <Modal
      title="While you were away"
      onClose={dismiss}
      footer={
        <>
          <Link className="btn ghost" to="/planner" onClick={dismiss}>
            Open the planner
          </Link>
          <span className="spacer" />
          <button className="btn primary" onClick={dismiss}>
            Got it
          </button>
        </>
      }
    >
      <p className="muted small debrief-from">{from ? `Changes from ${from}, made on another device or by someone you share with.` : 'Changes made on another device or by someone you share with.'}</p>
      <ul className="plain-list debrief-list">
        {lines.map(([icon, text], i) => (
          <li key={i}>
            <span aria-hidden className="debrief-icon">
              {icon}
            </span>
            {text}
          </li>
        ))}
      </ul>
    </Modal>
  )
}
