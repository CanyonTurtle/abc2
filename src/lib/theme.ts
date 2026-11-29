/**
 * Appearance: a colour theme (each with a light and a dark palette), light/dark/auto, a bezel style
 * (corner radii, borders, how raised buttons and rows look) and a density. Everything is CSS custom
 * properties set on <html>, so the stylesheet only ever refers to tokens (src/index.css :root holds
 * the defaults, which are the "Casebook" theme, "Rounded" bezel and "Comfortable" density).
 *
 * Kept per device (a phone may want Compact, a laptop Spacious), not synced.
 */

export type Mode = 'auto' | 'light' | 'dark'
export type BezelId = 'rounded' | 'soft' | 'sharp' | 'outline' | 'bevel'
export type DensityId = 'compact' | 'comfortable' | 'spacious'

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
    id: 'sunset',
    name: 'Sunset',
    light: { bg: '#faf4ef', surface: '#fffdfb', surface2: '#f4ebe3', border: '#eadccf', text: '#2b211b', muted: '#7a6a5f', accent: '#c2532d', accentSoft: '#f7e0d5', danger: '#b8322f', warn: '#a86d12' },
    dark: { bg: '#17120f', surface: '#211a16', surface2: '#2a211c', border: '#3b2f28', text: '#f1e7df', muted: '#ab9b8f', accent: '#f08a5d', accentSoft: '#45291d', danger: '#ec6d6a', warn: '#e8aa55', onAccent: '#221007' },
  },
  {
    id: 'graphite',
    name: 'Graphite',
    light: { bg: '#f4f4f5', surface: '#ffffff', surface2: '#ececee', border: '#dcdce0', text: '#18181b', muted: '#6b6b74', accent: '#27272a', accentSoft: '#e4e4e7', danger: '#c23b3b', warn: '#b8741a' },
    dark: { bg: '#0e0e10', surface: '#18181b', surface2: '#212125', border: '#2e2e33', text: '#ececef', muted: '#9a9aa3', accent: '#e4e4e7', accentSoft: '#2a2a2f', danger: '#e26a6a', warn: '#e0a24f', onAccent: '#111113' },
  },
  {
    id: 'meadow',
    name: 'Meadow',
    light: { bg: '#f6f7ef', surface: '#ffffff', surface2: '#eef0e3', border: '#dfe3cf', text: '#22261b', muted: '#6b7160', accent: '#5c7f1e', accentSoft: '#e6eed3', danger: '#c23b3b', warn: '#b8741a' },
    dark: { bg: '#12140e', surface: '#1a1d15', surface2: '#22261c', border: '#323828', text: '#e8ecdf', muted: '#a0a792', accent: '#a5cc5a', accentSoft: '#2c3a17', danger: '#e26a6a', warn: '#e0a24f', onAccent: '#141a07' },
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
    id: 'soft',
    name: 'Soft',
    hint: 'Big, friendly curves and soft shadows',
    vars: { '--r-xs': '6px', '--r-sm': '12px', '--r-md': '16px', '--r-lg': '20px', '--r-xl': '26px', '--row-shadow': '0 2px 10px rgb(0 0 0 / 0.05)' },
  },
  {
    id: 'sharp',
    name: 'Sharp',
    hint: 'Crisp, square corners',
    vars: { '--r-xs': '0px', '--r-sm': '2px', '--r-md': '3px', '--r-lg': '4px', '--r-xl': '4px', '--r-pill': '4px' },
  },
  {
    id: 'outline',
    name: 'Outline',
    hint: 'Flat, with stronger outlines',
    vars: { '--bw': '1.5px', '--shadow': 'none', '--r-xl': '14px' },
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
]

export const DENSITIES: { id: DensityId; name: string; vars: Record<string, string> }[] = [
  { id: 'compact', name: 'Compact', vars: { '--d': '0.78', '--fs': '14px' } },
  { id: 'comfortable', name: 'Comfortable', vars: {} },
  { id: 'spacious', name: 'Spacious', vars: { '--d': '1.18', '--fs': '16px' } },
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

let applied: string[] = []
/** Apply an appearance to the page (and the browser chrome's colour). */
export function applyAppearance(a: Appearance = DEFAULT_APPEARANCE) {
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
