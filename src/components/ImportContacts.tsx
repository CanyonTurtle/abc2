import { useMemo, useRef, useState } from 'react'
import { buildImport, planImport, type ImportRow, type RowAction } from '../lib/importContacts'
import { parseVCards } from '../lib/vcard'
import { useStore } from '../store'
import { SpacePicker } from './Spaces'
import { Modal } from './ui'

const WHY: Record<string, string> = {
  source: 'imported before',
  phone: 'same phone',
  email: 'same email',
  name: 'same name',
}

/**
 * Import people from a contacts file (.vcf): pick the file, review who's new and who matches
 * someone you already have, choose a space, import. The import can be undone from Settings.
 */
export function ImportContacts({ onClose }: { onClose: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const defaultSpace = useStore((s) => s.defaultSpace)
  const applyImport = useStore((s) => s.applyImport)
  const [file, setFile] = useState('')
  const [rows, setRows] = useState<ImportRow[] | null>(null)
  const [error, setError] = useState('')
  const [space, setSpace] = useState(defaultSpace)
  const [q, setQ] = useState('')
  const [done, setDone] = useState<{ added: number; updated: number } | null>(null)

  const read = async (f: File) => {
    setError('')
    try {
      const contacts = parseVCards(await f.text())
      if (!contacts.length) throw new Error('no contacts')
      setFile(f.name)
      setRows(planImport(contacts, useStore.getState()))
    } catch {
      setError('No contacts found in that file. Pick a .vcf (vCard) export.')
    }
  }

  const setAction = (key: string, action: RowAction) => setRows((rs) => rs!.map((r) => (r.key === key ? { ...r, action } : r)))
  const shown = useMemo(() => {
    const ql = q.trim().toLowerCase()
    return (rows ?? []).filter((r) => !ql || r.contact.name.toLowerCase().includes(ql) || r.contact.emails.some((e) => e.value.toLowerCase().includes(ql)))
  }, [rows, q])
  const nAdd = rows?.filter((r) => r.action === 'add').length ?? 0
  const nUpd = rows?.filter((r) => r.action === 'update').length ?? 0
  const setNew = (on: boolean) => setRows((rs) => rs!.map((r) => (r.match ? r : { ...r, action: on ? 'add' : 'skip' })))

  const run = () => {
    const s = useStore.getState()
    const { batch, add, update, notes, links } = buildImport(rows!, s, space, file)
    applyImport(batch, add, update, notes, links)
    setDone({ added: add.length, updated: update.length })
  }

  if (done)
    return (
      <Modal
        title="Contacts imported"
        onClose={onClose}
        footer={
          <button className="btn primary" onClick={onClose}>
            Done
          </button>
        }
      >
        <p>
          Added {done.added} {done.added === 1 ? 'person' : 'people'}
          {done.updated ? `, updated ${done.updated}` : ''}.
        </p>
        <p className="muted small">Changed your mind? Settings → Your data → Imports → Undo removes everyone this import added.</p>
      </Modal>
    )

  return (
    <Modal
      wide
      title="Import contacts"
      onClose={onClose}
      footer={
        rows ? (
          <>
            <SpacePicker value={space} onChange={setSpace} label="New people go in" />
            <span className="spacer" />
            <button className="btn ghost" onClick={onClose}>
              Cancel
            </button>
            <button className="btn primary" disabled={!nAdd && !nUpd} onClick={run}>
              Import{nAdd ? ` ${nAdd} new` : ''}
              {nUpd ? `${nAdd ? ',' : ''} update ${nUpd}` : ''}
            </button>
          </>
        ) : undefined
      }
    >
      <input
        ref={fileRef}
        type="file"
        accept=".vcf,text/vcard,text/x-vcard"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void read(f)
          e.target.value = ''
        }}
      />
      {!rows ? (
        <div className="import-start">
          <p>Choose a contacts file (.vcf). To get one:</p>
          <ul className="muted small">
            <li>
              <b>iPhone / iCloud:</b> on icloud.com/contacts select the people (or all), then ⚙︎ → Export vCard. On the phone you
              can also share a contact and save it to Files.
            </li>
            <li>
              <b>Google:</b> contacts.google.com → Export → vCard.
            </li>
          </ul>
          <button className="btn primary" onClick={() => fileRef.current?.click()}>
            Choose file…
          </button>
          {error && <p className="small error">{error}</p>}
        </div>
      ) : (
        <div className="import-review">
          <div className="row wrap import-tools">
            <span className="muted small">
              {rows.length} contacts in {file}
            </span>
            <span className="spacer" />
            <button className="link-btn small" onClick={() => setNew(true)}>
              All new
            </button>
            <button className="link-btn small" onClick={() => setNew(false)}>
              None new
            </button>
          </div>
          <input type="search" placeholder="Filter by name or email…" value={q} onChange={(e) => setQ(e.target.value)} />
          <ul className="import-list">
            {shown.map((r) => {
              const c = r.contact
              const reach = c.phones[0]?.value || c.emails[0]?.value || ''
              return (
                <li key={r.key} className={r.action === 'skip' ? 'skip' : ''}>
                  <span className="import-who">
                    <b>{c.name}</b>
                    <span className="muted small">
                      {reach}
                      {r.match && (
                        <>
                          {reach ? ' · ' : ''}
                          <span className={'pill' + (r.match.by === 'name' ? ' warn' : '')}>
                            {WHY[r.match.by]}: {r.match.entity.title}
                          </span>
                        </>
                      )}
                    </span>
                  </span>
                  <select value={r.action} aria-label={`What to do with ${c.name}`} onChange={(e) => setAction(r.key, e.target.value as RowAction)}>
                    {r.match ? (
                      <>
                        <option value="update">{r.match.by === 'source' ? 'Update' : 'Merge into'} {r.match.entity.title}</option>
                        <option value="add">Add as new</option>
                      </>
                    ) : (
                      <option value="add">Add</option>
                    )}
                    <option value="skip">Skip</option>
                  </select>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </Modal>
  )
}
