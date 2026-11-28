import { differenceInCalendarDays, format, isLeapYear, parseISO, startOfDay } from 'date-fns'
import type { Entity, EntityType } from '../types'
import { asList, NO_YEAR } from './fields'
import { firstGrapheme } from './palette'

/** A yearly date on a record: a birthday, or an entry in an "Important dates" field. */
export interface Occasion {
  entity: Entity
  /** e.g. "Wedding anniversary" (without the emoji) */
  text: string
  icon: string
  birthday: boolean
  /** the stored date, YYYY-MM-DD (year 1604 = unknown) */
  date: string
  /** next time it comes round, on or after the reference day */
  next: Date
  days: number
  /** years since (age for birthdays), when the year is known */
  years: number | null
  /** stable id: entity, label and month-day */
  key: string
}

const PICTO = /\p{Extended_Pictographic}/u
/** "💍 Wedding anniversary" → { icon: 💍, text: Wedding anniversary } */
export function splitLabel(label: string): { icon: string; text: string } {
  const l = label.trim()
  const g = firstGrapheme(l)
  if (g && PICTO.test(g)) return { icon: g, text: l.slice(g.length).trim() || 'Special day' }
  return { icon: '📅', text: l || 'Special day' }
}
export const slugLabel = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'day'

/** The yearly dates a record has. */
export function datesOf(e: Entity, types: EntityType[]): { label: string; date: string; birthday: boolean }[] {
  const out: { label: string; date: string; birthday: boolean }[] = []
  if (e.typeId === 'person' && typeof e.fields.birthday === 'string' && e.fields.birthday.length >= 10)
    out.push({ label: '🎂 Birthday', date: e.fields.birthday.slice(0, 10), birthday: true })
  const t = types.find((x) => x.id === e.typeId)
  for (const f of t?.fields ?? []) {
    if (f.type !== 'dates' || f.hidden) continue
    for (const d of asList(e.fields[f.key])) if (/^\d{4}-\d{2}-\d{2}/.test(d.value)) out.push({ label: d.label, date: d.value.slice(0, 10), birthday: false })
  }
  return out
}

function nextOn(date: string, from: Date): Date {
  const md = date.slice(5, 10)
  const at = (y: number) => {
    // Feb 29 falls on Feb 28 in other years
    const m = md === '02-29' && !isLeapYear(new Date(y, 0, 1)) ? '02-28' : md
    return parseISO(`${y}-${m}`)
  }
  const y = from.getFullYear()
  return at(y) >= from ? at(y) : at(y + 1)
}

/** Occasions coming up within `days` of `from` (0 = just that day), soonest first. */
export function upcomingOccasions(entities: Entity[], types: EntityType[], from: Date, days: number): Occasion[] {
  const day = startOfDay(from)
  const out: Occasion[] = []
  for (const e of entities) {
    for (const d of datesOf(e, types)) {
      const next = nextOn(d.date, day)
      const n = differenceInCalendarDays(next, day)
      if (n > days) continue
      const y = Number(d.date.slice(0, 4))
      const known = d.date.slice(0, 4) !== NO_YEAR && y > 1604 && y < next.getFullYear()
      const { icon, text } = d.birthday ? { icon: '🎂', text: 'Birthday' } : splitLabel(d.label)
      out.push({
        entity: e,
        text,
        icon,
        birthday: d.birthday,
        date: d.date,
        next,
        days: n,
        years: known ? next.getFullYear() - y : null,
        key: `${e.id}~${slugLabel(text)}~${d.date.slice(5, 10)}`,
      })
    }
  }
  return out.sort((a, b) => a.days - b.days || a.entity.title.localeCompare(b.entity.title))
}

/** "turns 36" for birthdays, "11 years" otherwise. */
export const yearsLabel = (o: Occasion) => (o.years === null ? '' : o.birthday ? `turns ${o.years}` : `${o.years} year${o.years === 1 ? '' : 's'}`)

/** One line: "🎂 Zoe · turns 36", "💍 Wedding anniversary · Zoe · 11 years". */
export function occasionLine(o: Occasion): string {
  const y = yearsLabel(o)
  return o.birthday ? `🎂 ${o.entity.title}${y ? ` · ${y}` : ''}` : `${o.icon} ${o.text} · ${o.entity.title}${y ? ` · ${y}` : ''}`
}

export const whenLabel = (o: Occasion) => `${o.days === 0 ? 'today' : o.days === 1 ? 'tomorrow' : `in ${o.days} days`} · ${format(o.next, 'EEE MMM d')}`
