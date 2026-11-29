// The helper against a fake Google token endpoint: exchange, device-bound refresh, refusals.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import worker from '../src/index.js'

const ORIGIN = 'https://canyonturtle.github.io'
const env = { GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'secret', SEAL_KEY: 'k'.repeat(44), ALLOWED_ORIGINS: ORIGIN }

// fake Google: one code, one refresh token; records what it was sent
const google = { calls: [], revoked: false }
globalThis.fetch = async (url, init) => {
  const p = new URLSearchParams(init.body)
  google.calls.push(Object.fromEntries(p))
  if (url.endsWith('/revoke')) {
    google.revoked = true
    return new Response('{}')
  }
  if (p.get('client_secret') !== 'secret') return new Response(JSON.stringify({ error: 'invalid_client' }), { status: 401 })
  if (p.get('grant_type') === 'authorization_code' && p.get('code') === 'good-code')
    return new Response(JSON.stringify({ access_token: 'at-1', expires_in: 3599, refresh_token: 'rt-1', scope: 's' }))
  if (p.get('grant_type') === 'refresh_token' && p.get('refresh_token') === 'rt-1' && !google.revoked)
    return new Response(JSON.stringify({ access_token: 'at-2', expires_in: 3599, scope: 's' }))
  return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })
}

const call = (path, body, origin = ORIGIN) =>
  worker.fetch(new Request('https://casebook-auth.example' + path, { method: 'POST', headers: { Origin: origin, 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }), env)
const device = () => crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
const b64 = (buf) => Buffer.from(buf).toString('base64url')
const signed = async (keys, blob) => {
  const { nonce } = await (await call('/v1/challenge')).json()
  const signature = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, new TextEncoder().encode(nonce)))
  return { blob, nonce, signature }
}

test('exchange returns an access token and a sealed refresh token that hides it', async () => {
  const keys = await device()
  const res = await call('/v1/exchange', { code: 'good-code', redirectUri: ORIGIN + '/abc2/', publicKey: await crypto.subtle.exportKey('jwk', keys.publicKey) })
  assert.equal(res.status, 200)
  const j = await res.json()
  assert.equal(j.access_token, 'at-1')
  assert.ok(j.blob && !j.blob.includes('rt-1') && !Buffer.from(j.blob, 'base64url').toString().includes('rt-1'))
  assert.equal(google.calls.at(-1).redirect_uri, ORIGIN + '/abc2/')
})

test('the device that signed in can refresh; another device with a copy of the blob cannot', async () => {
  const keys = await device()
  const { blob } = await (await call('/v1/exchange', { code: 'good-code', redirectUri: ORIGIN + '/abc2/', publicKey: await crypto.subtle.exportKey('jwk', keys.publicKey) })).json()
  const ok = await call('/v1/refresh', await signed(keys, blob))
  assert.equal(ok.status, 200)
  assert.equal((await ok.json()).access_token, 'at-2')
  const thief = await device()
  const stolen = await call('/v1/refresh', await signed(thief, blob))
  assert.equal(stolen.status, 401)
  assert.equal((await stolen.json()).error, 'signature')
})

test('challenges are needed, expire, and only come from the Worker', async () => {
  const keys = await device()
  const { blob } = await (await call('/v1/exchange', { code: 'good-code', redirectUri: ORIGIN + '/abc2/', publicKey: await crypto.subtle.exportKey('jwk', keys.publicKey) })).json()
  const s = await signed(keys, blob)
  const forged = `${Date.now() + 30000}.abc.def`
  const sig = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, new TextEncoder().encode(forged)))
  assert.equal((await call('/v1/refresh', { blob, nonce: forged, signature: sig })).status, 401)
  const realNow = Date.now
  Date.now = () => realNow() + 120_000
  try {
    assert.equal((await call('/v1/refresh', s)).status, 401)
  } finally {
    Date.now = realNow
  }
})

test('a tampered blob is refused', async () => {
  const keys = await device()
  const { blob } = await (await call('/v1/exchange', { code: 'good-code', redirectUri: ORIGIN + '/abc2/', publicKey: await crypto.subtle.exportKey('jwk', keys.publicKey) })).json()
  const bytes = Buffer.from(blob, 'base64url')
  bytes[20] ^= 1
  const res = await call('/v1/refresh', await signed(keys, bytes.toString('base64url')))
  assert.equal(res.status, 401)
  assert.equal((await res.json()).error, 'blob')
})

test('other origins are refused, and preflight only answers ours', async () => {
  assert.equal((await call('/v1/challenge', {}, 'https://evil.example')).status, 403)
  const pre = await worker.fetch(new Request('https://x/v1/refresh', { method: 'OPTIONS', headers: { Origin: ORIGIN } }), env)
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), ORIGIN)
})

test('a bad code, and a revoked grant, come back as clear errors', async () => {
  const keys = await device()
  const bad = await call('/v1/exchange', { code: 'nope', redirectUri: ORIGIN + '/abc2/', publicKey: await crypto.subtle.exportKey('jwk', keys.publicKey) })
  assert.equal(bad.status, 401)
  const { blob } = await (await call('/v1/exchange', { code: 'good-code', redirectUri: ORIGIN + '/abc2/', publicKey: await crypto.subtle.exportKey('jwk', keys.publicKey) })).json()
  assert.equal((await call('/v1/revoke', await signed(keys, blob))).status, 200)
  const after = await call('/v1/refresh', await signed(keys, blob))
  assert.equal(after.status, 401)
  assert.equal((await after.json()).error, 'revoked')
  google.revoked = false
})

test('the redirect address must be on one of our sites', async () => {
  const keys = await device()
  const res = await call('/v1/exchange', { code: 'good-code', redirectUri: 'https://evil.example/', publicKey: await crypto.subtle.exportKey('jwk', keys.publicKey) })
  assert.equal(res.status, 400)
  assert.equal((await res.json()).error, 'redirectUri')
})
