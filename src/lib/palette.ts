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
