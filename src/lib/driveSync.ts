import { useStore } from '../store'
import type { Space } from '../types'
import { gapi, GoogleError } from './google'
import { buildSpaceFile, fileFingerprint, mergeSpaceFile, type SpaceFile } from './spaceFile'
import { noteRemote } from './debrief'

/**
 * Records sync through one JSON file per space, in that Google account's hidden Drive app folder
 * (scope drive.appdata: only Casebook can see it, and it doesn't show up in the user's Drive).
 */
const FILE_NAME = 'casebook-space.json'
const DRIVE = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3'

interface DriveFileMeta {
  id: string
  version: string
}

async function findFile(email: string): Promise<DriveFileMeta | null> {
  const q = encodeURIComponent(`name='${FILE_NAME}' and trashed=false`)
  const r = await gapi<{ files: DriveFileMeta[] }>(email, `${DRIVE}/files?spaces=appDataFolder&q=${q}&fields=files(id,version)&orderBy=modifiedTime desc`)
  return r.files?.[0] ?? null
}

const meta = (email: string, id: string) => gapi<DriveFileMeta>(email, `${DRIVE}/files/${id}?fields=id,version`)
const download = (email: string, id: string) => gapi<SpaceFile>(email, `${DRIVE}/files/${id}?alt=media`)

async function create(email: string, file: SpaceFile): Promise<DriveFileMeta> {
  const boundary = 'casebook' + Math.random().toString(36).slice(2)
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
    JSON.stringify({ name: FILE_NAME, parents: ['appDataFolder'], mimeType: 'application/json' }) +
    `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n` +
    JSON.stringify(file) +
    `\r\n--${boundary}--`
  return gapi<DriveFileMeta>(email, `${UPLOAD}/files?uploadType=multipart&fields=id,version`, {
    method: 'POST',
    body,
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
  }, true)
}

const update = (email: string, id: string, file: SpaceFile) =>
  gapi<DriveFileMeta>(email, `${UPLOAD}/files/${id}?uploadType=media&fields=id,version`, {
    method: 'PATCH',
    body: JSON.stringify(file),
    headers: { 'Content-Type': 'application/json' },
  }, true)

/** Read an account's space file, if it has one (used to recognise an existing shared space). */
export async function readSpaceFile(email: string): Promise<{ meta: DriveFileMeta; file: SpaceFile } | null> {
  const m = await findFile(email)
  if (!m) return null
  return { meta: m, file: await download(email, m.id) }
}

/**
 * Pull → merge → push for one space. Drive has no conditional writes, so just before uploading we
 * re-check the file's version; if someone saved in between, merge again (up to 3 tries). If a write
 * still slips in, nothing is lost: that device keeps its edits locally and merges them back on its
 * next sync.
 */
export async function syncSpaceData(spaceId: string): Promise<{ spaceId: string; pulled: boolean; pushed: boolean }> {
  let pulled = false
  for (let attempt = 0; attempt < 3; attempt++) {
    const space = useStore.getState().spaces.find((x) => x.id === spaceId) as Space
    const email = space.email!
    let m: DriveFileMeta | null = null
    if (space.driveFileId) {
      try {
        m = await meta(email, space.driveFileId)
      } catch (e) {
        if (!(e instanceof GoogleError) || e.status !== 404) throw e
      }
    }
    m ??= await findFile(email)

    let remote: SpaceFile | null = null
    if (m) {
      remote = await download(email, m.id)
      // another device (or the browser vs. the Home Screen app) set this account up first: use its identity
      if (remote.space?.id && remote.space.id !== spaceId) {
        useStore.getState().rekeySpace(spaceId, remote.space.id)
        spaceId = remote.space.id
      }
      await adoptSpaceInfo(spaceId, remote.space, email)
      const { patch, changed } = mergeSpaceFile(useStore.getState(), remote, spaceId)
      const before = useStore.getState()
      if (Object.keys(patch).length) useStore.getState().applyRemote(patch)
      // what came in from other devices and people (not on this space's first sync: that's everything)
      if (space.lastDataSync) noteRemote(before, useStore.getState(), `${space.icon} ${space.name}`)
      pulled ||= changed
    }

    const s = useStore.getState()
    const local = buildSpaceFile(s, s.spaces.find((x) => x.id === spaceId)!)
    if (remote && fileFingerprint(local) === fileFingerprint(remote)) {
      s.patchSpace(spaceId, { driveFileId: m!.id, lastDataSync: new Date().toISOString() })
      return { spaceId, pulled, pushed: false }
    }
    if (m) {
      const now = await meta(email, m.id)
      if (now.version !== m.version) continue // someone saved meanwhile: merge their version first
    }
    const saved = m ? await update(email, m.id, local) : await create(email, local)
    s.patchSpace(spaceId, { driveFileId: saved.id, lastDataSync: new Date().toISOString() })
    return { spaceId, pulled, pushed: true }
  }
  throw new Error('The space kept changing while saving; will retry shortly')
}

/**
 * Space details live in the file so every device agrees:
 * - name/icon/color/shared: the latest change wins;
 * - calendar: the first one recorded wins. If this device made its own (e.g. the Home Screen app and
 *   the browser each set up the account before either had synced), adopt the recorded one and delete
 *   the duplicate, which is a calendar Casebook created, so it's ours to remove.
 */
async function adoptSpaceInfo(spaceId: string, r: SpaceFile['space'] | undefined, email: string) {
  if (!r) return
  const sp = useStore.getState().spaces.find((x) => x.id === spaceId)
  if (!sp) return
  const patch: Partial<Space> = {}
  if ((r.metaUpdatedAt ?? '') > (sp.metaUpdatedAt ?? ''))
    Object.assign(patch, { name: r.name, icon: r.icon, color: r.color, shared: r.shared, metaUpdatedAt: r.metaUpdatedAt })
  let duplicate: string | null = null
  if (r.calendarId && r.calendarId !== sp.calendarId) {
    duplicate = sp.calendarId ?? null
    Object.assign(patch, { calendarId: r.calendarId, calSynced: {} })
  }
  if (Object.keys(patch).length) useStore.getState().patchSpace(spaceId, patch)
  if (duplicate) {
    try {
      await gapi(email, `/calendars/${encodeURIComponent(duplicate)}`, { method: 'DELETE' })
    } catch {
      /* already gone, or no calendar permission yet: harmless */
    }
  }
}
