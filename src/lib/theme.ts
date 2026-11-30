import { parseHex } from './palette'

/**
 * Appearance: an accent colour (the rest of the palette, light and dark, is drawn from it),
 * light/dark/auto, a theme (corner radii, borders, how raised buttons and rows look; Liquid Glass
 * also makes surfaces see-through: called "bezels" in the code) and a density. Everything is CSS
 * custom properties set on <html>, so the stylesheet only ever refers to tokens (src/index.css :root
 * holds the defaults: the default accent, "Rounded" and "Comfortable").
 *
 * Kept per device (a phone may want Compact, a laptop Comfortable), not synced.
 */

export type Mode = 'auto' | 'light' | 'dark'
export type BezelId = 'rounded' | 'sharp' | 'bevel' | 'glass'
export type DensityId = 'compact' | 'comfortable'

export interface Appearance {
  /** the accent colour (hex) */
  accent: string
  mode: Mode
  bezel: BezelId
  density: DensityId
  /** older versions: a named colour theme, now its accent */
  theme?: string
}

export const DEFAULT_ACCENT = '#1f6f5c'
export const DEFAULT_APPEARANCE: Appearance = { accent: DEFAULT_ACCENT, mode: 'auto', bezel: 'rounded', density: 'comfortable' }

/** The colour themes there used to be, as the accent each one had. */
const LEGACY_ACCENTS: Record<string, string> = { casebook: '#1f6f5c', ocean: '#2463b8', plum: '#8a3f7a', graphite: '#27272a' }

type Palette = {
  bg: string
  surface: string
  surface2: string
  border: string
  text: string
  muted: string
  accent: string
  accentSoft: string
  danger: string
  warn: string
  /** text on the accent colour */
  onAccent: string
}

const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const toHex = (c: number[]) => '#' + c.map((x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, '0')).join('')
/** `a` mixed toward `b` by t (0 = a, 1 = b). */
const mix = (a: string, b: string, t: number) => {
  const x = rgb(a)
  const y = rgb(b)
  return toHex(x.map((v, i) => v + (y[i] - v) * t))
}
/** Relative luminance (WCAG), 0 black … 1 white. */
export function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The palette for an accent: neutrals faintly tinted toward it, the accent made readable for the mode. */
export function paletteFor(accent0: string, dark: boolean): Palette {
  const accent = parseHex(accent0) ?? DEFAULT_ACCENT
  if (!dark) {
    // a very pale accent would vanish on white: darken it until it reads
    let a = accent
    for (let i = 0; i < 8 && luminance(a) > 0.4; i++) a = mix(a, '#000000', 0.15)
    return {
      bg: mix('#f5f4f0', a, 0.03),
      surface: '#ffffff',
      surface2: mix('#f0efea', a, 0.04),
      border: mix('#e2e0d8', a, 0.05),
      text: '#1f2421',
      muted: '#6c716d',
      accent: a,
      accentSoft: mix(a, '#ffffff', 0.85),
      danger: '#c23b3b',
      warn: '#b8741a',
      onAccent: luminance(a) > 0.35 ? '#111413' : '#ffffff',
    }
  }
  // dark mode: lighten until it stands out on the dark surfaces
  let a = accent
  for (let i = 0; i < 10 && luminance(a) < 0.28; i++) a = mix(a, '#ffffff', 0.15)
  return {
    bg: mix('#141716', a, 0.03),
    surface: mix('#1c201e', a, 0.03),
    surface2: mix('#242927', a, 0.04),
    border: mix('#313735', a, 0.06),
    text: '#e6e9e7',
    muted: '#9aa19d',
    accent: a,
    accentSoft: mix('#1c201e', a, 0.22),
    danger: '#e26a6a',
    warn: '#e0a24f',
    onAccent: luminance(a) > 0.35 ? '#0e1412' : '#ffffff',
  }
}

interface Bezel {
  id: BezelId
  name: string
  hint: string
  vars: Record<string, string>
}

/** Every bezel token at its "Rounded" value (as in src/index.css :root); a bezel lists only what it changes. */
const BEZEL_BASE: Record<string, string> = {
  '--r-xs': '3px',
  '--r-sm': '8px',
  '--r-md': '10px',
  '--r-lg': '14px',
  '--r-xl': '18px',
  '--r-pill': '999px',
  '--bw': '1px',
  '--btn-shadow': 'none',
  '--btn-sheen': 'none',
  '--row-shadow': 'none',
}
/** All of a bezel's tokens, so it looks the same wherever it's applied (e.g. its preview in Settings). */
export const bezelVars = (id: BezelId): Record<string, string> => ({ ...BEZEL_BASE, ...(BEZELS.find((b) => b.id === id)?.vars ?? {}) })

export const BEZELS: Bezel[] = [
  { id: 'rounded', name: 'Rounded', hint: 'Gently rounded corners', vars: {} },
  {
    id: 'sharp',
    name: 'Sharp',
    hint: 'Crisp, square corners',
    vars: { '--r-xs': '0px', '--r-sm': '2px', '--r-md': '3px', '--r-lg': '4px', '--r-xl': '4px', '--r-pill': '4px' },
  },
  {
    id: 'bevel',
    name: 'Bevel',
    hint: 'Raised buttons and cards with highlights',
    vars: {
      '--r-sm': '7px',
      '--r-md': '9px',
      '--r-lg': '12px',
      '--btn-shadow': 'inset 0 1px 0 rgb(255 255 255 / 0.35), inset 0 -1px 0 rgb(0 0 0 / 0.12), 0 1px 2px rgb(0 0 0 / 0.18)',
      '--btn-sheen': 'linear-gradient(rgb(255 255 255 / 0.16), rgb(0 0 0 / 0.06))',
      '--row-shadow': 'inset 0 1px 0 rgb(255 255 255 / 0.08), 0 1px 2px rgb(0 0 0 / 0.14)',
      '--shadow': 'inset 0 1px 0 rgb(255 255 255 / 0.08), 0 2px 6px rgb(0 0 0 / 0.14)',
    },
  },
  {
    // the rest (see-through surfaces, blur, the colour behind, the floating tab bar) is CSS under
    // [data-bezel='glass'] in src/index.css, since it isn't only tokens
    id: 'glass',
    name: 'Liquid Glass',
    hint: 'See-through, frosted surfaces with a bright rim, and a floating tab bar',
    // Rounded's corners; only the floating tab bar is rounder (its own radius in the CSS)
    vars: {
      '--btn-shadow': 'inset 0 1px 0.5px rgb(255 255 255 / 0.55), inset 0 -1px 1px rgb(255 255 255 / 0.12), 0 2px 8px rgb(0 0 0 / 0.08)',
      '--row-shadow': 'inset 0 1px 0.5px rgb(255 255 255 / 0.5), 0 2px 10px rgb(0 0 0 / 0.05)',
    },
  },
]

export const DENSITIES: { id: DensityId; name: string; vars: Record<string, string> }[] = [
  { id: 'compact', name: 'Compact', vars: { '--d': '0.78', '--fs': '14px' } },
  { id: 'comfortable', name: 'Comfortable', vars: {} },
]

const paletteVars = (p: Palette): Record<string, string> => ({
  '--bg': p.bg,
  '--surface': p.surface,
  '--surface-2': p.surface2,
  '--border': p.border,
  '--text': p.text,
  '--muted': p.muted,
  '--accent': p.accent,
  '--accent-soft': p.accentSoft,
  '--danger': p.danger,
  '--warn': p.warn,
  '--on-accent': p.onAccent,
})

const darkQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null
export const isDark = (mode: Mode) => mode === 'dark' || (mode === 'auto' && !!darkQuery?.matches)

/** A saved appearance with any choice that no longer exists (a removed bezel or density) put back to the default; an old colour theme becomes its accent. */
export function normalizeAppearance(a?: Partial<Appearance>): Appearance {
  const x = { ...DEFAULT_APPEARANCE, ...a }
  const legacy = !a?.accent && a?.theme ? LEGACY_ACCENTS[a.theme] : undefined
  return {
    accent: parseHex(legacy ?? x.accent) ?? DEFAULT_ACCENT,
    mode: (['auto', 'light', 'dark'] as const).includes(x.mode) ? x.mode : DEFAULT_APPEARANCE.mode,
    bezel: BEZELS.some((b) => b.id === x.bezel) ? x.bezel : DEFAULT_APPEARANCE.bezel,
    density: DENSITIES.some((d) => d.id === x.density) ? x.density : DEFAULT_APPEARANCE.density,
  }
}

let applied: string[] = []
/** Apply an appearance to the page (and the browser chrome's colour). */
export function applyAppearance(a0: Appearance = DEFAULT_APPEARANCE) {
  const a = normalizeAppearance(a0)
  const root = document.documentElement
  const dark = isDark(a.mode)
  const palette = paletteFor(a.accent, dark)
  const vars: Record<string, string> = {
    ...paletteVars(palette),
    ...(dark ? { '--shadow': 'none' } : {}),
    ...bezelVars(a.bezel),
    ...(DENSITIES.find((d) => d.id === a.density)?.vars ?? {}),
  }
  for (const k of applied) if (!(k in vars)) root.style.removeProperty(k)
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v)
  applied = Object.keys(vars)
  root.style.colorScheme = dark ? 'dark' : 'light'
  root.dataset.mode = dark ? 'dark' : 'light'
  root.dataset.bezel = a.bezel
  root.dataset.density = a.density
  // the status bar / browser toolbar colour
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', palette.bg))
}

/** Keep an "auto" appearance in step with the system's light/dark setting. */
export function watchSystemMode(get: () => Appearance) {
  darkQuery?.addEventListener('change', () => applyAppearance(get()))
}
