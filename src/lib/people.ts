/** How many badges a PeopleStack of this many people shows: all of up to three, else two and "+N". */
export const stackSize = (n: number) => (n >= 4 ? 3 : n)

/** "Sam Rivera" → "SR", "Dad" → "D". */
export const initials = (title: string) => {
  const w = title.trim().split(/\s+/).filter(Boolean)
  return ((w[0]?.[0] ?? '') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase()
}

/** A Person field's value (a record id) as the person, if they still exist. */
export const personOf = <E extends { id: string; typeId: string }>(entities: E[], id: unknown): E | undefined =>
  typeof id === 'string' && id ? entities.find((e) => e.id === id && e.typeId === 'person') : undefined
