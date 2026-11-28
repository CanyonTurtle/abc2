/**
 * Google sign-in and Calendar API access, entirely in the browser (no backend).
 *
 * Auth uses the OAuth 2.0 token model (Google Identity Services). Access tokens last ~1 hour and
 * there is no refresh token without a server, so renewing needs a user tap (it opens Google's
 * popup, which browsers only allow from a gesture). A full-page redirect flow is offered as a
 * fallback for environments where the popup misbehaves (e.g. some iOS home-screen apps).
 *
 * Scopes: create and manage only the calendars this app creates, plus the account's email for display.
 */

export const SCOPES = ['https://www.googleapis.com/auth/calendar.app.created', 'email'].join(' ')
const API = 'https://www.googleapis.com/calendar/v3'
const TOKEN_KEY = 'casebook-google-token'
const REDIRECT_KEY = 'casebook-google-redirect'

export interface Token {
  access_token: string
  expires_at: number
}

/* ---------- token storage (session only: never persisted long-term) ---------- */

let token: Token | null = null
try {
  const raw = sessionStorage.getItem(TOKEN_KEY)
  if (raw) token = JSON.parse(raw)
} catch {
  /* storage unavailable */
}

export function currentToken(): Token | null {
  if (token && token.expires_at > Date.now() + 60_000) return token
  return null
}

function saveToken(t: Token | null) {
  token = t
  try {
    if (t) sessionStorage.setItem(TOKEN_KEY, JSON.stringify(t))
    else sessionStorage.removeItem(TOKEN_KEY)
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

/**
 * Ask Google for an access token. Must be called from a tap/click.
 * `prompt: 'consent'` the first time; '' afterwards (usually closes instantly).
 */
export async function signIn(clientId: string, opts: { prompt?: '' | 'consent' | 'select_account'; hint?: string } = {}): Promise<Token> {
  await loadGis()
  return new Promise((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPES,
      callback: (r) => {
        if (r.error || !r.access_token) return reject(new Error(r.error_description || r.error || 'Sign-in failed'))
        const t = { access_token: r.access_token, expires_at: Date.now() + (r.expires_in ?? 3600) * 1000 }
        saveToken(t)
        resolve(t)
      },
      error_callback: (e) =>
        reject(new Error(e.type === 'popup_closed' ? 'Sign-in window was closed' : e.type === 'popup_failed_to_open' ? 'popup_blocked' : e.message || e.type)),
    })
    client.requestAccessToken({ prompt: opts.prompt ?? '', login_hint: opts.hint })
  })
}

/* ---------- redirect sign-in (fallback) ---------- */

const redirectUri = () => `${location.origin}${import.meta.env.BASE_URL}`

export function signInWithRedirect(clientId: string, hint?: string) {
  const state = Math.random().toString(36).slice(2)
  sessionStorage.setItem(REDIRECT_KEY, JSON.stringify({ state, back: location.hash || '#/' }))
  const p = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: SCOPES,
    include_granted_scopes: 'true',
    state,
    ...(hint ? { login_hint: hint } : {}),
  })
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${p}`)
}

/**
 * On startup: if we just came back from the redirect flow, the token is in the URL fragment.
 * Store it and restore the route the user was on. Call before the router reads the hash.
 */
export function completeRedirectSignIn(): boolean {
  if (!location.hash.includes('access_token=') && !location.hash.includes('error=')) return false
  const p = new URLSearchParams(location.hash.slice(1))
  let saved: { state: string; back: string } | null = null
  try {
    saved = JSON.parse(sessionStorage.getItem(REDIRECT_KEY) ?? 'null')
  } catch {
    /* ignore */
  }
  sessionStorage.removeItem(REDIRECT_KEY)
  const ok = saved && p.get('state') === saved.state && p.get('access_token')
  if (ok) saveToken({ access_token: p.get('access_token')!, expires_at: Date.now() + Number(p.get('expires_in') ?? 3600) * 1000 })
  history.replaceState(null, '', location.pathname + location.search + (saved?.back ?? '#/'))
  return !!ok
}

export function signOut() {
  const t = token
  saveToken(null)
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

export async function gapi<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const t = currentToken()
  if (!t) throw new GoogleError(401, 'Not signed in')
  const res = await fetch(path.startsWith('http') ? path : API + path, {
    ...init,
    headers: { Authorization: `Bearer ${t.access_token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  })
  if (res.status === 401) saveToken(null)
  if (!res.ok) {
    let msg = res.statusText
    try {
      msg = (await res.json()).error?.message ?? msg
    } catch {
      /* ignore */
    }
    throw new GoogleError(res.status, msg)
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T)
}

export async function fetchEmail(): Promise<string | null> {
  try {
    const r = await gapi<{ email?: string }>('https://www.googleapis.com/oauth2/v3/userinfo')
    return r.email ?? null
  } catch {
    return null
  }
}
