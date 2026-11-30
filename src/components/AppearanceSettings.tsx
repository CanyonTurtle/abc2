import { type CSSProperties } from 'react'
import { BEZELS, bezelVars, DEFAULT_APPEARANCE, DENSITIES, isDark, THEMES, type Mode } from '../lib/theme'
import { useStore } from '../store'

/** Settings → Appearance: theme, light/dark, bezel style and density. Applies as you pick. */
export function AppearanceSettings() {
  const a = useStore((s) => s.appearance) ?? DEFAULT_APPEARANCE
  const set = useStore((s) => s.setAppearance)
  const dark = isDark(a.mode)
  return (
    <>
      <section className="card settings-group">
        <h3>Theme</h3>
        <div className="theme-grid" role="radiogroup" aria-label="Theme">
          {THEMES.map((t) => {
            const p = dark ? t.dark : t.light
            const on = a.theme === t.id
            return (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={on}
                className={'theme-card' + (on ? ' sel' : '')}
                style={{ '--tc-bg': p.bg, '--tc-surface': p.surface, '--tc-border': p.border, '--tc-text': p.text, '--tc-muted': p.muted, '--tc-accent': p.accent, '--tc-soft': p.accentSoft } as CSSProperties}
                onClick={() => set({ theme: t.id })}
              >
                <span className="tc-preview" aria-hidden>
                  <span className="tc-bar" />
                  <span className="tc-row">
                    <span className="tc-dot" />
                    <span className="tc-lines">
                      <i />
                      <i />
                    </span>
                  </span>
                  <span className="tc-btn" />
                </span>
                <span className="tc-name">{t.name}</span>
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
        <h3>Bezels</h3>
        <p className="muted small">The shape of buttons, cards and fields.</p>
        <div className="bezel-list" role="radiogroup" aria-label="Bezels">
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
