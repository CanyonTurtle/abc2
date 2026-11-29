/**
 * Google sign-in and Calendar API access, entirely in the browser (no backend).
 *
 * Auth uses the OAuth 2.0 token model (Google Identity Services). Access tokens last ~1 hour and
 * there is no refresh token without a server, so renewing needs a user tap (it opens Google's
 * popup, which browsers only allow from a gesture). A full-page redirect flow is offered as a
 * fallback for environments where the popup misbehaves (e.g. some iOS home-screen apps).
 *
 * With the sign-in helper (src/lib/authHelper.ts, server/auth), sign-in instead uses the redirect
 * with an authorization code and offline access: the helper trades it for a refresh token sealed to
 * this device, and expired access tokens are renewed silently.
 *
 * Scopes: create and manage only the calendars this app creates, plus the account's email for display.
 */
import { canRenew, exchangeCode, explainSignInError, forget, hasHelper, rememberSignIn, renew } from './authHelper'

export const SCOPES = [
  'https://www.googleapis.com/auth/calendar.app.created',
  'https://www.googleapis.com/auth/drive.appdata',
  'email',
].join(' ')
const API = 'https://www.googleapis.com/calendar/v3'
const TOKENS_KEY = 'casebook-google-tokens'
const REDIRECT_KEY = 'casebook-google-redirect'

export interface Token {
  access_token: string
  expires_at: number
}

/* ---------- tokens, one per signed-in account (session only: never persisted long-term) ---------- */

let tokens: Record<string, Token> = {}
try {
  tokens = JSON.parse(sessionStorage.getItem(TOKENS_KEY) ?? '{}')
} catch {
  /* storage unavailable */
}

export function currentToken(email: string | undefined | null): Token | null {
  const t = email ? tokens[email.toLowerCase()] : undefined
  return t && t.expires_at > Date.now() + 60_000 ? t : null
}

function saveToken(email: string, t: Token | null) {
  const key = email.toLowerCase()
  if (t) tokens[key] = t
  else delete tokens[key]
  try {
    sessionStorage.setItem(TOKENS_KEY, JSON.stringify(tokens))
  } catch {
    /* ignore */
  }
  tokenListeners.forEach((l) => l())
}

const tokenListeners = new Set<() => void>()
export const onTokenChange = (l: () => void) => {
  tokenListeners.add(l)
  return () => void tokenListeners.delete(l)
}

/* ---------- popup sign-in via Google Identity Services ---------- */

interface TokenResponse {
  access_token?: string
  expires_in?: number
  error?: string
  error_description?: string
}
interface TokenClient {
  requestAccessToken: (o?: { prompt?: string; login_hint?: string }) => void
}
declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (cfg: {
            client_id: string
            scope: string
            callback: (r: TokenResponse) => void
            error_callback?: (e: { type: string; message?: string }) => void
          }) => TokenClient
          revoke: (token: string, done?: () => void) => void
        }
      }
    }
  }
}

let gisLoading: Promise<void> | null = null
function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve()
  gisLoading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => {
      gisLoading = null
      reject(new Error('Could not load Google sign-in (are you offline?)'))
    }
    document.head.appendChild(s)
  })
  return gisLoading
}

/** Load Google's script ahead of time so a later tap can open the popup synchronously. */
export const preloadGoogle = () => loadGis().catch(() => {})

async function emailFor(access_token: string): Promise<string> {
  const r = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${access_token}` } })
  if (!r.ok) throw new Error('Could not read the Google account')
  const j = (await r.json()) as { email?: string }
  if (!j.email) throw new Error('Google did not share the account email')
  return j.email.toLowerCase()
}

/**
 * Ask Google for an access token and find out which account it's for. Must be called from a tap.
 * `hint` pre-selects an account (renewals); prompt 'select_account consent' when adding one.
 */
export async function signIn(
  clientId: string,
  opts: { prompt?: '' | 'consent' | 'select_account' | 'select_account consent'; hint?: string } = {},
): Promise<{ email: string; token: Token }> {
  // with the helper, sign-in is the redirect (it can ask for offline access); the page navigates away
  if (hasHelper()) {
    signInWithRedirect(clientId, { hint: opts.hint, adding: !!opts.prompt?.includes('select_account') })
    return new Promise(() => {})
  }
  await loadGis()
  const token = await new Promise<Token>((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPES,
      callback: (r) => {
        if (r.error || !r.access_token) return reject(new Error(r.error_description || r.error || 'Sign-in failed'))
        resolve({ access_token: r.access_token, expires_at: Date.now() + (r.expires_in ?? 3600) * 1000 })
      },
      error_callback: (e) =>
        reject(new Error(e.type === 'popup_closed' ? 'Sign-in window was closed' : e.type === 'popup_failed_to_open' ? 'popup_blocked' : e.message || e.type)),
    })
    client.requestAccessToken({ prompt: opts.prompt ?? '', login_hint: opts.hint })
  })
  const email = await emailFor(token.access_token)
  saveToken(email, token)
  return { email, token }
}

/* ---------- redirect sign-in (fallback) ---------- */

const redirectUri = () => `${location.origin}${import.meta.env.BASE_URL}`

export function signInWithRedirect(clientId: string, opts: { hint?: string; adding?: boolean } = {}) {
  const state = Math.random().toString(36).slice(2)
  const code = hasHelper()
  sessionStorage.setItem(REDIRECT_KEY, JSON.stringify({ state, back: location.hash || '#/', adding: !!opts.adding }))
  const p = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(),
    // with the helper: a one-time code it trades for a refresh token (consent makes Google issue one)
    response_type: code ? 'code' : 'token',
    ...(code ? { access_type: 'offline' } : {}),
    scope: SCOPES,
    include_granted_scopes: 'true',
    state,
    ...(opts.adding ? { prompt: 'select_account consent' } : code ? { prompt: 'consent' } : {}),
    ...(opts.hint ? { login_hint: opts.hint } : {}),
  })
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${p}`)
}

/**
 * On startup: if we just came back from the redirect flow, the token is in the URL fragment.
 * Take it out (restoring the route) before the router reads the hash; resolve the account afterwards.
 */
export function completeRedirectSignIn(): Promise<{ email: string; adding: boolean } | null> | null {
  // the code flow (sign-in helper) comes back with ?code=… in the query
  const q = new URLSearchParams(location.search)
  if (q.has('code') || (q.has('error') && q.has('state'))) return completeCodeSignIn(q)
  if (!location.hash.includes('access_token=') && !location.hash.includes('error=')) return null
  const p = new URLSearchParams(location.hash.slice(1))
  let saved: { state: string; back: string; adding: boolean } | null = null
  try {
    saved = JSON.parse(sessionStorage.getItem(REDIRECT_KEY) ?? 'null')
  } catch {
    /* ignore */
  }
  sessionStorage.removeItem(REDIRECT_KEY)
  history.replaceState(null, '', location.pathname + location.search + (saved?.back ?? '#/'))
  const access_token = p.get('access_token')
  if (!saved || p.get('state') !== saved.state || !access_token) return Promise.resolve(null)
  const token = { access_token, expires_at: Date.now() + Number(p.get('expires_in') ?? 3600) * 1000 }
  const adding = saved.adding
  return emailFor(access_token)
    .then((email) => {
      saveToken(email, token)
      return { email, adding }
    })
    .catch(() => null)
}

function completeCodeSignIn(q: URLSearchParams): Promise<{ email: string; adding: boolean } | null> {
  let saved: { state: string; back: string; adding: boolean } | null = null
  try {
    saved = JSON.parse(sessionStorage.getItem(REDIRECT_KEY) ?? 'null')
  } catch {
    /* ignore */
  }
  sessionStorage.removeItem(REDIRECT_KEY)
  history.replaceState(null, '', location.pathname + (saved?.back ?? '#/'))
  const code = q.get('code')
  if (q.get('error')) return fail(`Google didn’t sign you in (${q.get('error')}).`)
  // the sign-in started in another window (e.g. a Home Screen app that opened Google in Safari)
  if (!saved) return fail('The sign-in came back in a different window from the one that started it. Start it again from the same window (on iPhone: from the Home Screen app, or all in Safari).')
  if (q.get('state') !== saved.state || !code) return fail('The sign-in reply didn’t match the request. Try again.')
  const adding = saved.adding
  return exchangeCode(code, redirectUri())
    .then(async (t) => {
      const token = { access_token: t.access_token, expires_at: Date.now() + (t.expires_in ?? 3600) * 1000 }
      const email = await emailFor(token.access_token)
      saveToken(email, token)
      rememberSignIn(email, t.blob)
      if (!t.blob) lastSignInError = 'Signed in, but Google didn’t grant offline access, so this sign-in will still expire in an hour.'
      return { email, adding }
    })
    .catch((e) => fail(explainSignInError(e)))
}

let lastSignInError = ''
function fail(msg: string) {
  lastSignInError = msg
  return Promise.resolve(null)
}
/** Why the last redirect sign-in failed (once), to show the user. */
export function takeSignInError(): string {
  const m = lastSignInError
  lastSignInError = ''
  return m
}

/** Renew an expired sign-in without asking (sign-in helper). True when there's a fresh token. */
export async function renewToken(email: string): Promise<boolean> {
  if (currentToken(email)) return true
  const t = await renew(email)
  if (!t) return false
  saveToken(email, { access_token: t.access_token, expires_at: Date.now() + (t.expires_in ?? 3600) * 1000 })
  return true
}
export { canRenew }

export function signOut(email: string) {
  void forget(email)
  const t = currentToken(email)
  saveToken(email, null)
  if (t) {
    if (window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(t.access_token)
    else fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(t.access_token)}`, { method: 'POST' }).catch(() => {})
  }
}

/* ---------- API ---------- */

export class GoogleError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Call a Google API as `email`. Paths starting with "/" are Calendar API paths. */
export async function gapi<T = unknown>(email: string, path: string, init: RequestInit = {}, raw = false): Promise<T> {
  // an expired sign-in renews itself when the helper can
  if (!currentToken(email) && canRenew(email)) await renewToken(email).catch(() => false)
  const t = currentToken(email)
  if (!t) throw new GoogleError(401, 'Not signed in')
  const res = await fetch(path.startsWith('http') ? path : API + path, {
    ...init,
    headers: { Authorization: `Bearer ${t.access_token}`, ...(init.body && typeof init.body === 'string' && !raw ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) },
  })
  if (res.status === 401) saveToken(email, null)
  if (!res.ok) {
    let msg = res.statusText
    try {
      msg = (await res.json()).error?.message ?? msg
    } catch {
      /* ignore */
    }
    throw new GoogleError(res.status, msg)
  }
  if (res.status === 204) return undefined as T
  const text = await res.text()
  return (text ? JSON.parse(text) : undefined) as T
}
