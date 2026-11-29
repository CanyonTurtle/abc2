// Casebook sign-in helper: keeps Google sign-ins alive without the app asking every hour.
//
// The app is a web page (a "public client"): it can't hold a secret, so Google only gives it access
// tokens that last an hour. This Worker is a "confidential client": it holds the OAuth client
// secret, so it can turn a one-time sign-in code into a refresh token and later use that refresh
// token for new access tokens.
//
// It stores nothing. The refresh token goes back to the app *sealed* (AES-GCM, with a key only this
// Worker has) together with the public half of a key pair the app made on that device, whose
// private half the browser won't let any script read. Every refresh must be signed by that
// private key over a fresh challenge, so a copied blob is useless on any other device.
//
//   POST /v1/exchange   { code, redirectUri, publicKey } → { access_token, expires_in, blob? }
//   POST /v1/challenge                               → { nonce }
//   POST /v1/refresh    { blob, nonce, signature }   → { access_token, expires_in }
//   POST /v1/revoke     { blob, nonce, signature }   → {}   (signing out: Google forgets the grant)
//   GET  /v1/health                                  → ok
//
// Settings (wrangler.jsonc "vars"): GOOGLE_CLIENT_ID, ALLOWED_ORIGINS (comma separated).
// Secrets (uploaded by CI, never committed): GOOGLE_CLIENT_SECRET, SEAL_KEY (32 random bytes, base64).

const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token'
const GOOGLE_REVOKE = 'https://oauth2.googleapis.com/revoke'
const CHALLENGE_TTL_MS = 60_000

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const origin = request.headers.get('Origin') ?? ''
    const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
    const cors = allowed.includes(origin)
      ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' }
      : {}
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors } })

    if (url.pathname === '/v1/health') return new Response('ok', { headers: cors })
    if (request.method === 'OPTIONS') return new Response(null, { status: cors['Access-Control-Allow-Origin'] ? 204 : 403, headers: cors })
    // Browsers send the page's origin; this is what keeps other sites' pages from using the helper.
    // (A script outside a browser can claim any origin, which is why refreshes also need the device key.)
    if (!cors['Access-Control-Allow-Origin']) return json(403, { error: 'origin' })
    if (request.method !== 'POST') return json(405, { error: 'method' })
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.SEAL_KEY) return json(503, { error: 'not_configured' })

    let body
    try {
      body = await request.json()
    } catch {
      return json(400, { error: 'bad_json' })
    }
    try {
      switch (url.pathname) {
        case '/v1/exchange':
          return json(200, await exchange(env, body, allowed))
        case '/v1/challenge':
          return json(200, { nonce: await makeNonce(env) })
        case '/v1/refresh':
          return json(200, await refresh(env, body))
        case '/v1/revoke':
          return json(200, await revoke(env, body))
        default:
          return json(404, { error: 'not_found' })
      }
    } catch (e) {
      if (e instanceof HttpError) return json(e.status, { error: e.code, ...(e.detail ? { detail: e.detail } : {}) })
      return json(500, { error: 'internal' })
    }
  },
}

class HttpError extends Error {
  constructor(status, code, detail) {
    super(code)
    this.status = status
    this.code = code
    this.detail = detail
  }
}

/* ---------- the endpoints ---------- */

async function exchange(env, { code, redirectUri, publicKey }, allowed) {
  if (typeof code !== 'string' || !code) throw new HttpError(400, 'code')
  // the app's own page (the redirect sign-in), on one of our sites
  if (typeof redirectUri !== 'string' || !allowed.some((o) => redirectUri === o || redirectUri.startsWith(o + '/'))) throw new HttpError(400, 'redirectUri')
  const pk = checkPublicKey(publicKey)
  const t = await google(env, { grant_type: 'authorization_code', code, redirect_uri: redirectUri })
  const out = { access_token: t.access_token, expires_in: t.expires_in, scope: t.scope }
  // Google only issues a refresh token on the first consent (the app asks for consent when it has none)
  if (t.refresh_token) out.blob = await seal(env, { v: 1, rt: t.refresh_token, pk, iat: Date.now() })
  return out
}

async function refresh(env, body) {
  const sealed = await openSigned(env, body)
  const t = await google(env, { grant_type: 'refresh_token', refresh_token: sealed.rt })
  return { access_token: t.access_token, expires_in: t.expires_in, scope: t.scope }
}

async function revoke(env, body) {
  const sealed = await openSigned(env, body)
  await fetch(GOOGLE_REVOKE, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: sealed.rt }) })
  return {}
}

/** Open a blob and check the request is signed by the device it was sealed for. */
async function openSigned(env, { blob, nonce, signature }) {
  if (typeof blob !== 'string' || typeof nonce !== 'string' || typeof signature !== 'string') throw new HttpError(400, 'fields')
  if (!(await checkNonce(env, nonce))) throw new HttpError(401, 'challenge')
  let sealed
  try {
    sealed = await unseal(env, blob)
  } catch {
    throw new HttpError(401, 'blob')
  }
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: sealed.pk.x, y: sealed.pk.y, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64d(signature), new TextEncoder().encode(nonce))
  if (!ok) throw new HttpError(401, 'signature')
  return sealed
}

/** Call Google's token endpoint as the confidential client. */
async function google(env, params) {
  const res = await fetch(GOOGLE_TOKEN, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...params, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET }),
  })
  const t = await res.json().catch(() => ({}))
  // invalid_grant: the grant was revoked or expired; the app falls back to signing in again
  // (Google's error code goes back too: it says what's misconfigured, and it's no secret)
  if (!res.ok) throw new HttpError(t.error === 'invalid_grant' ? 401 : 502, t.error === 'invalid_grant' ? 'revoked' : 'google', String(t.error ?? res.status))
  return t
}

function checkPublicKey(pk) {
  if (!pk || pk.kty !== 'EC' || pk.crv !== 'P-256' || typeof pk.x !== 'string' || typeof pk.y !== 'string') throw new HttpError(400, 'publicKey')
  return { x: pk.x, y: pk.y }
}

/* ---------- sealing and challenges (stateless: everything is keyed by SEAL_KEY) ---------- */

const keys = new Map()
async function keyFor(env, use) {
  const id = use + env.SEAL_KEY
  if (!keys.has(id)) {
    // separate keys for sealing and for challenges, both derived from the one secret
    const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(use + ':' + env.SEAL_KEY))
    keys.set(
      id,
      use === 'seal'
        ? crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
        : crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']),
    )
  }
  return keys.get(id)
}

async function seal(env, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(env, 'seal'), new TextEncoder().encode(JSON.stringify(data)))
  return b64e(concat(iv, new Uint8Array(ct)))
}

async function unseal(env, blob) {
  const bytes = b64d(blob)
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await keyFor(env, 'seal'), bytes.slice(12))
  const data = JSON.parse(new TextDecoder().decode(pt))
  if (data.v !== 1 || !data.rt || !data.pk) throw new Error('blob')
  return data
}

/** "expires.random.mac": good for a minute, and only ever made by this Worker. */
async function makeNonce(env) {
  const body = `${Date.now() + CHALLENGE_TTL_MS}.${b64e(crypto.getRandomValues(new Uint8Array(16)))}`
  const mac = await crypto.subtle.sign('HMAC', await keyFor(env, 'nonce'), new TextEncoder().encode(body))
  return `${body}.${b64e(new Uint8Array(mac))}`
}

async function checkNonce(env, nonce) {
  const i = nonce.lastIndexOf('.')
  if (i < 0) return false
  const body = nonce.slice(0, i)
  const exp = Number(body.split('.')[0])
  if (!(exp > Date.now()) || exp - Date.now() > CHALLENGE_TTL_MS) return false
  try {
    return await crypto.subtle.verify('HMAC', await keyFor(env, 'nonce'), b64d(nonce.slice(i + 1)), new TextEncoder().encode(body))
  } catch {
    return false
  }
}

/* ---------- base64url ---------- */

function b64e(bytes) {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function b64d(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}
const concat = (a, b) => {
  const out = new Uint8Array(a.length + b.length)
  out.set(a)
  out.set(b, a.length)
  return out
}
