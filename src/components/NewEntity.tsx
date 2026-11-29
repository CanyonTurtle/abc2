import { NewGoalModal } from './NewGoal'
import { useState, type CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import { SpacePicker } from './Spaces'
import { Modal } from './ui'

export function NewEntityModal({
  onClose,
  defaultType = 'person',
  lockType,
  goTo = true,
  onImport,
}: {
  /** offer "Import contacts…" (the Library) */
  onImport?: () => void
  onClose: () => void
  defaultType?: string
  lockType?: boolean
  goTo?: boolean
}) {
  const types = useStore((s) => s.types)
  const createEntity = useStore((s) => s.createEntity)
  const nav = useNavigate()
  const [typeId, setTypeId] = useState(defaultType)
  const [title, setTitle] = useState('')
  const [space, setSpace] = useState(useStore.getState().defaultSpace)

  const create = () => {
    if (!title.trim()) return
    const defaults =
      typeId === 'goal'
        ? { source: 'manual', target: 1, unit: '', period: 'week', widget: 'progress', showOnDashboard: true }
        : typeId === 'task'
          ? { done: false }
          : {}
    const e = createEntity(typeId, title.trim(), defaults, { space })
    onClose()
    if (goTo) nav(`/entities/${e.id}`)
  }

  const t = types.find((x) => x.id === typeId)
  // goals start from a template (what counts towards them)
  if (typeId === 'goal') return <NewGoalModal onClose={onClose} />
  return (
    <Modal
      title={`New ${t?.name.toLowerCase() ?? 'entry'}`}
      onClose={onClose}
      footer={
        <>
          {onImport && (
            <button className="btn ghost" onClick={onImport}>
              Import contacts…
            </button>
          )}
          <span className="spacer" />
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={create} disabled={!title.trim()}>
            Create
          </button>
        </>
      }
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          create()
        }}
      >
        {!lockType && (
          <div className="type-grid">
            {types.map((x) => (
              <button
                type="button"
                key={x.id}
                className={'type-opt' + (x.id === typeId ? ' sel' : '')}
                style={{ '--c': x.color } as CSSProperties}
                onClick={() => setTypeId(x.id)}
              >
                <span>{x.icon}</span>
                {x.name}
              </button>
            ))}
          </div>
        )}
        <SpacePicker value={space} onChange={setSpace} label="Save in" remember />
        <input
          className="title-input"
          autoFocus
          placeholder={typeId === 'person' ? 'Name' : 'Title'}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </form>
    </Modal>
  )
}
