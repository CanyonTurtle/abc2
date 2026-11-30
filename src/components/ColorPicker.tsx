import { useEffect, useState, type CSSProperties } from 'react'
import { HUE_NAMES, PALETTE, SHADE_NAMES, SHADE_STEPS, parseHex } from '../lib/palette'

/**
 * Colour choice everywhere a look is picked: each hue in five shades (columns are hues, rows run light
 * to dark; the middle row is the familiar set), any colour from the device's picker, or typed as hex.
 * With `defaultColor`, a first swatch stands for "the default", reported as `undefined`.
 */
export function ColorPicker({
  value,
  onChange,
  defaultColor,
  defaultLabel = 'Default',
}: {
  value: string
  onChange: (color: string | undefined) => void
  defaultColor?: string
  defaultLabel?: string
}) {
  const inPalette = PALETTE.some((shades) => shades.includes(value.toLowerCase()))
  const [hex, setHex] = useState(value)
  useEffect(() => setHex(value), [value])
  const typed = parseHex(hex)
  return (
    <div className="color-picker">
      <div className="color-grid" role="listbox" aria-label="Color">
        {SHADE_STEPS.map((_, si) =>
          PALETTE.map((shades, hi) => {
            const c = shades[si]
            const name = `${HUE_NAMES[hi]}${SHADE_NAMES[si] ? ', ' + SHADE_NAMES[si] : ''}`
            const sel = value.toLowerCase() === c
            return (
              <button
                key={c}
                type="button"
                role="option"
                aria-selected={sel}
                className={'swatch cg-swatch' + (sel ? ' sel' : '')}
                style={{ background: c }}
                title={name}
                aria-label={name}
                onClick={() => onChange(c)}
              />
            )
          }),
        )}
      </div>
      <div className="color-more">
        {defaultColor && (
          <button
            type="button"
            className={'swatch color-default' + (value.toLowerCase() === defaultColor.toLowerCase() ? ' sel' : '')}
            style={{ background: defaultColor }}
            onClick={() => onChange(undefined)}
            title={defaultLabel}
            aria-label={`${defaultLabel} color`}
          >
            <span aria-hidden>↺</span>
          </button>
        )}
        <label className={'swatch custom-swatch' + (!inPalette && value !== defaultColor ? ' sel' : '')} title="Any color" style={{ background: value } as CSSProperties}>
          <span aria-hidden>＋</span>
          <input type="color" aria-label="Any color" value={parseHex(value) ?? '#888888'} onChange={(e) => onChange(e.target.value)} />
        </label>
        <input
          className="hex-input"
          aria-label="Color as hex"
          placeholder="#3a7bd5"
          value={hex}
          spellCheck={false}
          autoCapitalize="none"
          onChange={(e) => {
            setHex(e.target.value)
            const c = parseHex(e.target.value)
            if (c) onChange(c)
          }}
          onBlur={() => !typed && setHex(value)}
        />
      </div>
    </div>
  )
}
