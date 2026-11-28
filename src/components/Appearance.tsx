import { useState, type CSSProperties } from 'react'
import { COLORS, EMOJI, firstGrapheme } from '../lib/palette'
import { lookOf, typeOf, useStore } from '../store'
import type { Entity } from '../types'
import { Modal } from './ui'

/** Pick a per-record emoji and color. Changes apply live; "Use type default" clears both. */
export function AppearancePicker({ entity, onClose }: { entity: Entity; onClose: () => void }) {
  const types = useStore((s) => s.types)
  const updateEntity = useStore((s) => s.updateEntity)
  const t = typeOf(types, entity.typeId)
  const look = lookOf(types, entity)
  const [custom, setCustom] = useState('')

  const set = (patch: Partial<Pick<Entity, 'icon' | 'color'>>) => updateEntity(entity.id, patch)
  const custom1 = firstGrapheme(custom)

  return (
    <Modal
      title="Icon & color"
      onClose={onClose}
      footer={
        <>
          <button
            className="btn ghost"
            disabled={!entity.icon && !entity.color}
            onClick={() => set({ icon: undefined, color: undefined })}
          >
            Use {t.name.toLowerCase()} default
          </button>
          <span className="spacer" />
          <button className="btn primary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <div className="appearance" style={{ '--c': look.color } as CSSProperties}>
        <div className="appearance-preview">
          <span className="detail-icon big">{look.icon}</span>
          <span className="chip">
            <span>
              <span className="chip-icon">{look.icon}</span>
              <span className="chip-label">{entity.title}</span>
            </span>
          </span>
        </div>

        <div className="label">Icon</div>
        <div className="emoji-grid" role="listbox" aria-label="Icon">
          {[t.icon, ...EMOJI.filter((e) => e !== t.icon)].map((e) => (
            <button
              key={e}
              type="button"
              role="option"
              aria-selected={look.icon === e}
              className={'emoji-opt' + (look.icon === e ? ' sel' : '')}
              onClick={() => set({ icon: e === t.icon ? undefined : e })}
            >
              {e}
            </button>
          ))}
        </div>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            if (custom1) set({ icon: custom1 })
            setCustom('')
          }}
        >
          <input
            placeholder="Or type / paste any emoji"
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            enterKeyHint="done"
            aria-label="Custom emoji"
          />
          <button className="btn" disabled={!custom1}>
            Use {custom1}
          </button>
        </form>

        <div className="label">Color</div>
        <div className="swatches">
          {[t.color, ...COLORS.filter((c) => c !== t.color)].map((c) => (
            <button
              key={c}
              type="button"
              className={'swatch' + (look.color === c ? ' sel' : '')}
              style={{ background: c }}
              onClick={() => set({ color: c === t.color ? undefined : c })}
              aria-label={`Color ${c}${c === t.color ? ' (type default)' : ''}`}
              aria-pressed={look.color === c}
            />
          ))}
          <label className="swatch custom-swatch" title="Custom color" style={{ background: look.color }}>
            <span aria-hidden>＋</span>
            <input type="color" aria-label="Custom color" value={look.color} onChange={(e) => set({ color: e.target.value })} />
          </label>
        </div>
      </div>
    </Modal>
  )
}
