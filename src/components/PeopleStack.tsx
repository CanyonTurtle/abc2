import type { CSSProperties } from 'react'
import { lookOf, useStore } from '../store'
import type { Entity } from '../types'
import { initials } from '../lib/people'

/**
 * Who's in it: each person as their own emoji (when they have one) or their initials, in their
 * colour. Up to three show; four or more show the first two and "+N".
 */
export function PeopleStack({ people, className = '' }: { people: Entity[]; className?: string }) {
  const types = useStore((s) => s.types)
  if (!people.length) return null
  const shown = people.length >= 4 ? people.slice(0, 2) : people // the third badge is then +N
  const rest = people.length - shown.length
  return (
    <span className={'people-stack ' + className} title={people.map((p) => p.title).join(', ')} aria-label={'With ' + people.map((p) => p.title).join(', ')}>
      {shown.map((p) => (
        <i key={p.id} className={p.icon ? 'emoji' : ''} style={{ '--pc': lookOf(types, p).color } as CSSProperties}>
          {p.icon || initials(p.title)}
        </i>
      ))}
      {rest > 0 && <i className="more">+{rest}</i>}
    </span>
  )
}
