/** Colors offered for types and records. Mid-tone so they work as tints in light and dark mode. */
export const COLORS = [
  '#2f7dd1', // blue
  '#4a8fa8', // teal
  '#1f8a5c', // green
  '#7a9a2e', // olive
  '#c9a227', // gold
  '#d1702f', // orange
  '#d14545', // red
  '#b3407d', // magenta
  '#8a56cc', // purple
  '#5b5fc7', // indigo
  '#8a6a4f', // brown
  '#6b6b6b', // gray
]

export const HUE_NAMES = ['Blue', 'Teal', 'Green', 'Olive', 'Gold', 'Orange', 'Red', 'Magenta', 'Purple', 'Indigo', 'Brown', 'Gray']

/** Shades of each hue, lightest to darkest: + mixes toward white, − toward black; 0 is the hue itself. */
export const SHADE_STEPS = [0.5, 0.26, 0, -0.22, -0.42]
export const SHADE_NAMES = ['lightest', 'light', '', 'dark', 'darkest']

/** A hex colour mixed toward white (t > 0) or black (t < 0) by |t|. */
export function shade(hex: string, t: number): string {
  const n = parseInt(hex.slice(1), 16)
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  const to = t > 0 ? 255 : 0
  const out = ch.map((c) => Math.round(c + (to - c) * Math.abs(t)))
  return '#' + out.map((c) => c.toString(16).padStart(2, '0')).join('')
}

/** Every hue in every shade: PALETTE[hue][shade]; the middle shade is the hue in COLORS. */
export const PALETTE: string[][] = COLORS.map((c) => SHADE_STEPS.map((t) => (t === 0 ? c : shade(c, t))))

/** "#abc" or "#aabbcc" (with or without the #), as "#aabbcc"; null if it isn't one. */
export function parseHex(s: string): string | null {
  const t = s.trim().replace(/^#/, '').toLowerCase()
  if (/^[0-9a-f]{3}$/.test(t)) return '#' + [...t].map((c) => c + c).join('')
  if (/^[0-9a-f]{6}$/.test(t)) return '#' + t
  return null
}

/** Quick-pick emoji, roughly grouped: people & relationships, activities, places & things, symbols. */
export const EMOJI = [
  '👤', '🧑', '👩', '👨', '👵', '👴', '🧒', '👶', '🧑‍🤝‍🧑', '👪', '💑', '🤝',
  '🏀', '⚽', '🏃', '🚴', '🏋️', '🧘', '🎸', '🎨', '📚', '✍️', '🍳', '☕',
  '🏠', '🏢', '⛪', '🏫', '🌐', '💻', '📁', '🛠️', '🚀', '🎯', '💼', '💰',
  '❤️', '⭐', '🔥', '💧', '🌱', '🍎', '🎁', '🎂', '✈️', '🐶', '🐱', '🙏',
]

/** First user-perceived character (keeps multi-codepoint emoji like 🧑‍🤝‍🧑 intact). */
export function firstGrapheme(s: string): string {
  const t = s.trim()
  if (!t) return ''
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter
  if (Seg) {
    for (const { segment } of new Seg(undefined, { granularity: 'grapheme' }).segment(t)) return segment
  }
  return Array.from(t)[0] ?? ''
}
