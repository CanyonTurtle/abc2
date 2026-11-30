/**
 * Appearance: a colour theme (each with a light and a dark palette), light/dark/auto, a bezel style
 * (corner radii, borders, how raised buttons and rows look) and a density. Everything is CSS custom
 * properties set on <html>, so the stylesheet only ever refers to tokens (src/index.css :root holds
 * the defaults, which are the "Casebook" theme, "Rounded" bezel and "Comfortable" density).
 *
 * Kept per device (a phone may want Compact, a laptop Comfortable), not synced.
 */

export type Mode = 'auto' | 'light' | 'dark'
export type BezelId = 'rounded' | 'sharp' | 'bevel' | 'glass'
export type DensityId = 'compact' | 'comfortable'

export interface Appearance {
  theme: string
  mode: Mode
  bezel: BezelId
  density: DensityId
}

export const DEFAULT_APPEARANCE: Appearance = { theme: 'casebook', mode: 'auto', bezel: 'rounded', density: 'comfortable' }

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
  onAccent?: string
}

export interface Theme {
  id: string
  name: string
  light: Palette
  dark: Palette
}

export const THEMES: Theme[] = [
  {
    id: 'casebook',
    name: 'Casebook',
    light: { bg: '#f5f4f0', surface: '#ffffff', surface2: '#f0efea', border: '#e2e0d8', text: '#1f2421', muted: '#6c716d', accent: '#1f6f5c', accentSoft: '#dcebe5', danger: '#c23b3b', warn: '#b8741a' },
    dark: { bg: '#141716', surface: '#1c201e', surface2: '#242927', border: '#313735', text: '#e6e9e7', muted: '#9aa19d', accent: '#4fb89a', accentSoft: '#1f3a32', danger: '#e26a6a', warn: '#e0a24f', onAccent: '#0e1a16' },
  },
  {
    id: 'ocean',
    name: 'Ocean',
    light: { bg: '#f2f5f8', surface: '#ffffff', surface2: '#e9eef3', border: '#d8e0e8', text: '#1a2430', muted: '#62707f', accent: '#2463b8', accentSoft: '#dbe7f6', danger: '#c23b3b', warn: '#b8741a' },
    dark: { bg: '#0f141a', surface: '#161d26', surface2: '#1e2731', border: '#2b3642', text: '#e3e9f0', muted: '#93a1b0', accent: '#5b9cf0', accentSoft: '#1b2f4a', danger: '#e26a6a', warn: '#e0a24f', onAccent: '#0b1420' },
  },
  {
    id: 'plum',
    name: 'Plum',
    light: { bg: '#f7f3f6', surface: '#ffffff', surface2: '#f1eaef', border: '#e5dae2', text: '#2a1f27', muted: '#756771', accent: '#8a3f7a', accentSoft: '#f1dfec', danger: '#c23b3b', warn: '#b8741a' },
    dark: { bg: '#161115', surface: '#1f181d', surface2: '#282027', border: '#3a2e37', text: '#efe5ec', muted: '#a8979f', accent: '#d48bc4', accentSoft: '#3d2437', danger: '#e26a6a', warn: '#e0a24f', onAccent: '#1d0f19' },
  },
  {
    id: 'graphite',
    name: 'Graphite',
    light: { bg: '#f4f4f5', surface: '#ffffff', surface2: '#ececee', border: '#dcdce0', text: '#18181b', muted: '#6b6b74', accent: '#27272a', accentSoft: '#e4e4e7', danger: '#c23b3b', warn: '#b8741a' },
    dark: { bg: '#0e0e10', surface: '#18181b', surface2: '#212125', border: '#2e2e33', text: '#ececef', muted: '#9a9aa3', accent: '#e4e4e7', accentSoft: '#2a2a2f', danger: '#e26a6a', warn: '#e0a24f', onAccent: '#111113' },
  },
]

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
    vars: {
      '--r-xs': '6px',
      '--r-sm': '14px',
      '--r-md': '18px',
      '--r-lg': '22px',
      '--r-xl': '28px',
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
  '--on-accent': p.onAccent ?? '#fff',
})

const darkQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null
export const isDark = (mode: Mode) => mode === 'dark' || (mode === 'auto' && !!darkQuery?.matches)
export const themeOf = (id: string) => THEMES.find((t) => t.id === id) ?? THEMES[0]

/** A saved appearance with any choice that no longer exists (a removed theme, bezel or density) put back to the default. */
export function normalizeAppearance(a?: Partial<Appearance>): Appearance {
  const x = { ...DEFAULT_APPEARANCE, ...a }
  return {
    theme: THEMES.some((t) => t.id === x.theme) ? x.theme : DEFAULT_APPEARANCE.theme,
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
  const palette = (dark ? themeOf(a.theme).dark : themeOf(a.theme).light)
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
