import { useStore } from '../store'
import type { Space } from '../types'
import { gapi, GoogleError } from './google'
import { buildSpaceFile, fileFingerprint, mergeSpaceFile, type SpaceFile } from './spaceFile'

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
export async function syncSpaceData(spaceId: string): Promise<{ pulled: boolean; pushed: boolean }> {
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
      const { patch, changed } = mergeSpaceFile(useStore.getState(), remote, spaceId)
      if (Object.keys(patch).length) useStore.getState().applyRemote(patch)
      pulled ||= changed
    }

    const s = useStore.getState()
    const local = buildSpaceFile(s, s.spaces.find((x) => x.id === spaceId)!)
    if (remote && fileFingerprint(local) === fileFingerprint(remote)) {
      s.patchSpace(spaceId, { driveFileId: m!.id, lastDataSync: new Date().toISOString() })
      return { pulled, pushed: false }
    }
    if (m) {
      const now = await meta(email, m.id)
      if (now.version !== m.version) continue // someone saved meanwhile: merge their version first
    }
    const saved = m ? await update(email, m.id, local) : await create(email, local)
    s.patchSpace(spaceId, { driveFileId: saved.id, lastDataSync: new Date().toISOString() })
    return { pulled, pushed: true }
  }
  throw new Error('The space kept changing while saving; will retry shortly')
}
