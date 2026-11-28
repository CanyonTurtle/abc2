import { useState, type CSSProperties } from 'react'
import { COLORS, EMOJI, firstGrapheme } from '../lib/palette'
import { lookOf, typeOf, useStore } from '../store'
import type { Entity } from '../types'
import { Modal } from './ui'

/**
 * Emoji grid + free-text emoji + color swatches. Used for records and saved views.
 * `defaultIcon/defaultColor` (if given) are listed first; picking them reports `undefined`.
 */
export function LookFields({
  icon,
  color,
  defaultIcon,
  defaultColor,
  onChange,
}: {
  icon: string
  color: string
  defaultIcon?: string
  defaultColor?: string
  onChange: (patch: { icon?: string; color?: string }) => void
}) {
  const [custom, setCustom] = useState('')
  const custom1 = firstGrapheme(custom)
  const emoji = defaultIcon ? [defaultIcon, ...EMOJI.filter((e) => e !== defaultIcon)] : EMOJI
  const colors = defaultColor ? [defaultColor, ...COLORS.filter((c) => c !== defaultColor)] : COLORS
  return (
    <div className="appearance" style={{ '--c': color } as CSSProperties}>
      <div className="label">Icon</div>
      <div className="emoji-grid" role="listbox" aria-label="Icon">
        {emoji.map((e) => (
          <button
            key={e}
            type="button"
            role="option"
            aria-selected={icon === e}
            className={'emoji-opt' + (icon === e ? ' sel' : '')}
            onClick={() => onChange({ icon: e === defaultIcon ? undefined : e })}
          >
            {e}
          </button>
        ))}
      </div>
      <div className="row">
        <input
          placeholder="Or type / paste any emoji"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              if (custom1) onChange({ icon: custom1 })
              setCustom('')
            }
          }}
          enterKeyHint="done"
          aria-label="Custom emoji"
        />
        <button
          type="button"
          className="btn"
          disabled={!custom1}
          onClick={() => {
            onChange({ icon: custom1 })
            setCustom('')
          }}
        >
          Use {custom1}
        </button>
      </div>

      <div className="label">Color</div>
      <div className="swatches">
        {colors.map((c) => (
          <button
            key={c}
            type="button"
            className={'swatch' + (color === c ? ' sel' : '')}
            style={{ background: c }}
            onClick={() => onChange({ color: c === defaultColor ? undefined : c })}
            aria-label={`Color ${c}${c === defaultColor ? ' (default)' : ''}`}
            aria-pressed={color === c}
          />
        ))}
        <label className="swatch custom-swatch" title="Custom color" style={{ background: color }}>
          <span aria-hidden>＋</span>
          <input type="color" aria-label="Custom color" value={color.startsWith('#') ? color : '#888888'} onChange={(e) => onChange({ color: e.target.value })} />
        </label>
      </div>
    </div>
  )
}

/** Pick a per-record emoji and color. Changes apply live; "Use type default" clears both. */
export function AppearancePicker({ entity, onClose }: { entity: Entity; onClose: () => void }) {
  const types = useStore((s) => s.types)
  const updateEntity = useStore((s) => s.updateEntity)
  const t = typeOf(types, entity.typeId)
  const look = lookOf(types, entity)

  return (
    <Modal
      title="Icon & color"
      onClose={onClose}
      footer={
        <>
          <button
            className="btn ghost"
            disabled={!entity.icon && !entity.color}
            onClick={() => updateEntity(entity.id, { icon: undefined, color: undefined })}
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
      <div className="appearance-preview" style={{ '--c': look.color } as CSSProperties}>
        <span className="detail-icon big">{look.icon}</span>
        <span className="chip">
          <span>
            {look.icon && <span className="chip-icon">{look.icon}</span>}
            <span className="chip-label">{entity.title}</span>
          </span>
        </span>
      </div>
      <LookFields
        icon={look.icon}
        color={look.color}
        defaultIcon={entity.typeId === 'task' ? undefined : t.icon}
        defaultColor={t.color}
        onChange={(patch) => updateEntity(entity.id, patch)}
      />
    </Modal>
  )
}
