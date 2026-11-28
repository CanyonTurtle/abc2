import type { ListEntry } from '../types'
import { NO_YEAR } from './fields'

/** What Casebook takes from a contact card. */
export interface Contact {
  uid?: string
  name: string
  phones: ListEntry[]
  emails: ListEntry[]
  /** YYYY-MM-DD, with year 1604 when the card has none */
  birthday?: string
  address?: string
  company?: string
  note?: string
}

interface Prop {
  group: string
  name: string
  params: Record<string, string[]>
  value: string
}

/**
 * Read a .vcf file (vCard 2.1, 3.0 or 4.0) as exported by iCloud / iOS Contacts, Google Contacts,
 * Outlook and Android. Photos and contact groups are skipped.
 */
export function parseVCards(text: string): Contact[] {
  const lines = unfold(text.replace(/\r\n?/g, '\n'))
  const out: Contact[] = []
  let card: Prop[] | null = null
  for (const line of lines) {
    if (/^BEGIN:VCARD$/i.test(line.trim())) card = []
    else if (/^END:VCARD$/i.test(line.trim())) {
      if (card) {
        const c = toContact(card)
        if (c) out.push(c)
      }
      card = null
    } else if (card && line.trim()) {
      const p = parseLine(line)
      if (p) card.push(p)
    }
  }
  return out
}

/** Continuation lines start with a space or tab; quoted-printable lines end with "=". */
function unfold(text: string): string[] {
  const raw = text.split('\n')
  const out: string[] = []
  for (const l of raw) {
    const prev = out.length - 1
    if ((l.startsWith(' ') || l.startsWith('\t')) && prev >= 0) out[prev] += l.slice(1)
    else if (prev >= 0 && /ENCODING=QUOTED-PRINTABLE/i.test(out[prev]) && out[prev].endsWith('=')) out[prev] = out[prev].slice(0, -1) + l
    else out.push(l)
  }
  return out
}

function parseLine(line: string): Prop | null {
  // the value starts at the first ":" outside double quotes
  let i = 0
  let q = false
  for (; i < line.length; i++) {
    if (line[i] === '"') q = !q
    else if (line[i] === ':' && !q) break
  }
  if (i >= line.length) return null
  const head = line.slice(0, i).split(';')
  let value = line.slice(i + 1)
  let name = head[0]
  let group = ''
  const dot = name.indexOf('.')
  if (dot > 0) {
    group = name.slice(0, dot).toLowerCase()
    name = name.slice(dot + 1)
  }
  const params: Record<string, string[]> = {}
  for (const p of head.slice(1)) {
    const eq = p.indexOf('=')
    const k = (eq < 0 ? 'TYPE' : p.slice(0, eq)).toUpperCase()
    const vals = (eq < 0 ? p : p.slice(eq + 1)).replace(/"/g, '').split(',').map((v) => v.trim().toLowerCase())
    params[k] = [...(params[k] ?? []), ...vals]
  }
  if (params.ENCODING?.includes('quoted-printable')) value = decodeQP(value, params.CHARSET?.[0]).replace(/\r\n?/g, '\n')
  else if (params.ENCODING?.includes('b') || params.ENCODING?.includes('base64')) value = '' // photos etc.
  return { group, name: name.toUpperCase(), params, value }
}

function decodeQP(s: string, charset = 'utf-8'): string {
  const bytes: number[] = []
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '=' && /^[0-9A-F]{2}$/i.test(s.slice(i + 1, i + 3))) {
      bytes.push(parseInt(s.slice(i + 1, i + 3), 16))
      i += 2
    } else bytes.push(s.charCodeAt(i) & 0xff)
  }
  try {
    return new TextDecoder(charset).decode(new Uint8Array(bytes))
  } catch {
    return new TextDecoder().decode(new Uint8Array(bytes))
  }
}

/** Split a structured value on unescaped ";" and unescape each part. */
function parts(v: string): string[] {
  return v.split(/(?<!\\);/).map(unescape)
}
const unescape = (v: string) => v.replace(/\\n/gi, '\n').replace(/\\([,;\\:])/g, '$1').trim()

/** Apple writes custom/standard labels as X-ABLabel on a group: "_$!<Mobile>!$_" or "Discord". */
const appleLabel = (s: string) => {
  const m = s.match(/^_\$!<(.+)>!\$_$/)
  return (m ? m[1] : s).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
}

function phoneLabel(types: string[], custom?: string): string {
  if (custom) return custom === 'iphone' ? 'mobile' : custom
  if (types.some((t) => t === 'cell' || t === 'mobile' || t === 'iphone')) return 'mobile'
  if (types.includes('fax')) return types.includes('work') ? 'work fax' : 'fax'
  if (types.includes('pager')) return 'pager'
  if (types.includes('work')) return 'work'
  if (types.includes('home')) return 'home'
  if (types.includes('main')) return 'main'
  return 'other'
}
function emailLabel(types: string[], custom?: string): string {
  if (custom) return custom
  if (types.includes('work')) return 'work'
  if (types.includes('home') || types.includes('personal')) return 'personal'
  return 'other'
}
const isPref = (p: Prop) => p.params.TYPE?.includes('pref') || !!p.params.PREF

function birthday(v: string, p: Prop): string | undefined {
  const s = v.trim()
  let m = s.match(/^--(\d{2})-?(\d{2})/) // no year (vCard 4)
  if (m) return `${NO_YEAR}-${m[1]}-${m[2]}`
  m = s.match(/^(\d{4})-?(\d{2})-?(\d{2})/)
  if (!m) return undefined
  const year = p.params['X-APPLE-OMIT-YEAR'] ? NO_YEAR : m[1]
  return `${year}-${m[2]}-${m[3]}`
}

function toContact(props: Prop[]): Contact | null {
  const get = (n: string) => props.filter((p) => p.name === n)
  if (get('KIND').some((p) => p.value.toLowerCase() === 'group') || get('X-ADDRESSBOOKSERVER-KIND').some((p) => p.value.toLowerCase() === 'group'))
    return null
  const labelOf = (p: Prop) => {
    const l = p.group && props.find((x) => x.group === p.group && x.name === 'X-ABLABEL')
    return l ? appleLabel(l.value) : undefined
  }
  const ordered = (ps: Prop[]) => [...ps.filter(isPref), ...ps.filter((p) => !isPref(p))]

  const phones: ListEntry[] = []
  for (const p of ordered(get('TEL'))) {
    const value = unescape(p.value.replace(/^tel:/i, ''))
    if (value && !phones.some((x) => x.value === value)) phones.push({ label: phoneLabel(p.params.TYPE ?? [], labelOf(p)), value })
  }
  const emails: ListEntry[] = []
  for (const p of ordered(get('EMAIL'))) {
    const value = unescape(p.value.replace(/^mailto:/i, ''))
    if (value && !emails.some((x) => x.value.toLowerCase() === value.toLowerCase())) emails.push({ label: emailLabel((p.params.TYPE ?? []).filter((t) => t !== 'internet' && t !== 'pref'), labelOf(p)), value })
  }

  let name = unescape(get('FN')[0]?.value ?? '')
  if (!name) {
    const n = parts(get('N')[0]?.value ?? '')
    name = [n[3], n[1], n[2], n[0], n[4]].filter(Boolean).join(' ')
  }
  const org = parts(get('ORG')[0]?.value ?? '').filter(Boolean)[0]
  const title = unescape(get('TITLE')[0]?.value ?? '')
  const company = [org, title].filter(Boolean).join(' · ') || undefined
  name ||= org || emails[0]?.value || phones[0]?.value || ''
  if (!name) return null

  const adr = ordered(get('ADR'))[0]
  let address: string | undefined
  if (adr) {
    const [, ext, street, city, region, code, country] = parts(adr.value)
    const line2 = [city, [region, code].filter(Boolean).join(' ')].filter(Boolean).join(', ')
    address = [[street, ext].filter(Boolean).join(', '), line2, country].filter(Boolean).join('\n') || undefined
  }
  const bday = get('BDAY')[0]
  return {
    uid: unescape(get('UID')[0]?.value ?? '') || undefined,
    name,
    phones,
    emails,
    birthday: bday ? birthday(bday.value, bday) : undefined,
    address,
    company,
    note: unescape(get('NOTE')[0]?.value ?? '') || undefined,
  }
}
