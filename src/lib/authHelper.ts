/**
 * Talks to the sign-in helper (server/auth): a small Worker that holds the OAuth client secret, so
 * sign-ins can be renewed silently instead of asking you to sign in every hour.
 *
 * On this device we keep:
 *  - a key pair made by the browser whose private half no script can read (IndexedDB, non-extractable);
 *  - per account, a "blob": the refresh token sealed by the Worker together with that key's public
 *    half. The blob is useless on its own: every renewal must be signed by this device's key.
 *
 * Enabled when the app is built with VITE_AUTH_URL (the deploy workflow sets it from the repository
 * variable AUTH_URL). Without it, sign-in works as before (hourly).
 */

export const AUTH_URL = ((import.meta.env.VITE_AUTH_URL as string | undefined) ?? '').replace(/\/+$/, '')
export const hasHelper = () => !!AUTH_URL

const BLOBS_KEY = 'casebook-auth-blobs'

function blobs(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(BLOBS_KEY) ?? '{}')
  } catch {
    return {}
  }
}
function setBlob(email: string, blob: string | null) {
  const b = blobs()
  if (blob) b[email.toLowerCase()] = blob
  else delete b[email.toLowerCase()]
  try {
    localStorage.setItem(BLOBS_KEY, JSON.stringify(b))
  } catch {
    /* ignore */
  }
}
/** Can this account be renewed without asking? */
export const canRenew = (email: string | undefined | null) => hasHelper() && !!email && !!blobs()[email.toLowerCase()]

/* ---------- the device key (IndexedDB) ---------- */

function idb<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('casebook-auth', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('keys')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const tx = open.result.transaction('keys', mode)
      const req = run(tx.objectStore('keys'))
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
      tx.oncomplete = () => open.result.close()
    }
  })
}

let deviceKey: Promise<CryptoKeyPair> | null = null
/** This device's key pair, made once. The private half can sign but can never be read out. */
function getDeviceKey(): Promise<CryptoKeyPair> {
  deviceKey ??= (async () => {
    const saved = await idb<CryptoKeyPair | undefined>('readonly', (s) => s.get('device')).catch(() => undefined)
    if (saved) return saved
    const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
    await idb('readwrite', (s) => s.put(keys, 'device'))
    return keys
  })()
  return deviceKey
}

/* ---------- calls ---------- */

export class HelperError extends Error {
  status: number
  code: string
  /** Google's error code, when Google refused */
  detail?: string
  constructor(status: number, code: string, detail?: string) {
    super(code)
    this.status = status
    this.code = code
    this.detail = detail
  }
}

/** Why a sign-in through the helper failed, in words (shown when you come back from Google). */
export function explainSignInError(e: unknown): string {
  if (e instanceof HelperError) {
    if (e.code === 'unreachable') return `Couldn’t reach the sign-in helper at ${AUTH_URL} (${e.detail}). Offline, or blocked?`
    if (e.code === 'origin') return 'The sign-in helper doesn’t accept requests from this site.'
    if (e.code === 'not_configured') return 'The sign-in helper is missing its settings (client ID or secret): re-run its deploy.'
    if (e.code === 'revoked') return 'Google says the sign-in code was already used or has expired. Try signing in again.'
    if (e.code === 'redirectUri') return 'The sign-in helper doesn’t accept this page as the sign-in address.'
    if (e.detail === 'invalid_client' || e.detail === 'unauthorized_client')
      return 'Google rejected the helper’s client ID or secret: check GOOGLE_CLIENT_SECRET (in mvpgc) belongs to the client whose ID the helper was deployed with.'
    if (e.detail === 'redirect_uri_mismatch') return 'Google rejected the sign-in address: add this page’s address to the client’s Authorized redirect URIs.'
    return `The sign-in helper couldn’t finish (${e.code}${e.detail ? `: ${e.detail}` : ''}).`
  }
  // anything else is a problem on this device (e.g. its sign-in key): say exactly what
  return `Sign-in failed on this device: ${(e as Error)?.name ?? 'Error'}: ${(e as Error)?.message || String(e)}`
}

async function post<T>(path: string, body: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(AUTH_URL + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  } catch (e) {
    // the request never got an answer the page may read: offline, blocked, or refused by CORS
    throw new HelperError(0, 'unreachable', `${path}: ${(e as Error)?.message ?? e}`)
  }
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new HelperError(res.status, (j as { error?: string }).error ?? 'error', (j as { detail?: string }).detail)
  return j as T
}

const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** A request signed by this device, over a fresh challenge from the helper. */
async function signed(email: string) {
  const blob = blobs()[email.toLowerCase()]
  if (!blob) throw new HelperError(401, 'no_blob')
  const { nonce } = await post<{ nonce: string }>('/v1/challenge', {})
  const { privateKey } = await getDeviceKey()
  const signature = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, new TextEncoder().encode(nonce)))
  return { blob, nonce, signature }
}

interface Tokens {
  access_token: string
  expires_in: number
}

/** After the redirect sign-in: trade Google's one-time code for tokens (and this device's blob). */
export async function exchangeCode(code: string, redirectUri: string): Promise<Tokens & { blob?: string }> {
  const { publicKey } = await getDeviceKey()
  return post('/v1/exchange', { code, redirectUri, publicKey: await crypto.subtle.exportKey('jwk', publicKey) })
}
export const rememberSignIn = (email: string, blob: string | undefined) => blob && setBlob(email, blob)

/**
 * A new access token without asking, or null when the account has to sign in again (revoked, expired,
 * or never set up here). Network trouble throws, so a flaky connection doesn't forget the sign-in.
 */
export async function renew(email: string): Promise<Tokens | null> {
  if (!canRenew(email)) return null
  try {
    return await post<Tokens>('/v1/refresh', await signed(email))
  } catch (e) {
    if (e instanceof HelperError && e.status === 401) {
      setBlob(email, null)
      return null
    }
    throw e
  }
}

/** Signing out: Google forgets the grant, and this device forgets the blob. */
export async function forget(email: string) {
  if (!canRenew(email)) return
  try {
    await post('/v1/revoke', await signed(email))
  } catch {
    /* offline or already gone: forgetting locally is what matters */
  }
  setBlob(email, null)
}
