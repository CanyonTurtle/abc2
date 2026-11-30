import { type CSSProperties } from 'react'
import { BEZELS, bezelVars, DEFAULT_ACCENT, DEFAULT_APPEARANCE, DENSITIES, type Mode } from '../lib/theme'
import { ColorPicker } from './ColorPicker'
import { useStore } from '../store'

/** Settings → Appearance: theme (the bezel style) and light/dark, accent colour, density. Applies as you pick. */
export function AppearanceSettings() {
  const a = useStore((s) => s.appearance) ?? DEFAULT_APPEARANCE
  const set = useStore((s) => s.setAppearance)
  return (
    <>
      <section className="card settings-group">
        <h3>Theme</h3>
        <p className="muted small">The look of buttons, cards and fields.</p>
        <div className="bezel-list" role="radiogroup" aria-label="Theme">
          {BEZELS.map((b) => {
            const on = a.bezel === b.id
            return (
              <button
                key={b.id}
                type="button"
                role="radio"
                aria-checked={on}
                className={'bezel-opt' + (on ? ' sel' : '') + (b.id === 'glass' ? ' glass-preview' : '')}
                // each option previews itself in its own style
                style={bezelVars(b.id) as CSSProperties}
                onClick={() => set({ bezel: b.id })}
              >
                <span className="bezel-sample" aria-hidden>
                  <span className="btn primary small">Save</span>
                  <span className="btn small">Cancel</span>
                  <span className="fchip">Chip</span>
                </span>
                <span className="bezel-text">
                  <span>{b.name}</span>
                  <span className="muted small">{b.hint}</span>
                </span>
              </button>
            )
          })}
        </div>
        <div className="seg appearance-seg" role="radiogroup" aria-label="Light or dark">
          {(
            [
              ['auto', 'Auto'],
              ['light', '☀️ Light'],
              ['dark', '🌙 Dark'],
            ] as [Mode, string][]
          ).map(([v, label]) => (
            <button key={v} type="button" role="radio" aria-checked={a.mode === v} className={a.mode === v ? 'sel' : ''} onClick={() => set({ mode: v })}>
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="card settings-group">
        <h3>Accent color</h3>
        <p className="muted small">Buttons, links and highlights; the backgrounds take a faint tint of it.</p>
        <ColorPicker value={a.accent} defaultColor={DEFAULT_ACCENT} onChange={(c) => set({ accent: c ?? DEFAULT_ACCENT })} />
      </section>

      <section className="card settings-group">
        <h3>Density</h3>
        <p className="muted small">How much room things get: compact fits more on the screen.</p>
        <div className="seg appearance-seg" role="radiogroup" aria-label="Density">
          {DENSITIES.map((d) => (
            <button key={d.id} type="button" role="radio" aria-checked={a.density === d.id} className={a.density === d.id ? 'sel' : ''} onClick={() => set({ density: d.id })}>
              {d.name}
            </button>
          ))}
        </div>
        <p className="muted small">Appearance is saved on this device only, so your phone and computer can differ.</p>
      </section>
    </>
  )
}
