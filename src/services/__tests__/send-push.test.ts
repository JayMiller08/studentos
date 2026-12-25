import { describe, expect, it } from 'vitest'
import {
  createPushHandler,
  type PushProfileRow,
  type PushSubscriptionRow,
} from '../../../supabase/functions/send-push/logic.ts'
import {
  base64UrlDecode,
  base64UrlEncode,
  createVapidAuthHeader,
  encryptWebPushPayload,
  type PushSubscriptionKeys,
  type SendWebPushResult,
} from '../../../supabase/functions/send-push/webpush.ts'

async function generateVapidPair() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const privJwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  return {
    publicKey: base64UrlEncode(pubRaw),
    privateKey: privJwk.d!,
    verifyKey: pair.publicKey,
  }
}

async function generateUaSubscription() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ])
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const auth = crypto.getRandomValues(new Uint8Array(16))
  return {
    pair,
    pubRaw,
    auth,
    keys: {
      p256dh: base64UrlEncode(pubRaw),
      auth: base64UrlEncode(auth),
    },
  }
}

/**
 * Independent RFC 8291 + RFC 8188 receiver-side decryptor to verify our
 * sender encryption is 100% spec-compliant.
 */
async function decryptAes128Gcm(
  body: Uint8Array<ArrayBuffer>,
  uaPrivateKey: CryptoKey,
  uaPublicRaw: Uint8Array<ArrayBuffer>,
  authSecret: Uint8Array<ArrayBuffer>,
): Promise<string> {
  const salt = body.slice(0, 16)
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength)
  const rs = view.getUint32(16, false)
  expect(rs).toBe(4096)
  const idlen = body[20]!
  expect(idlen).toBe(65)
  const asPublicRaw = body.slice(21, 21 + idlen)
  const ciphertext = body.slice(21 + idlen)

  const asPublicKey = await crypto.subtle.importKey(
    'raw',
    asPublicRaw,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  )
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: asPublicKey }, uaPrivateKey, 256),
  )

  const enc = new TextEncoder()
  const prefix = enc.encode('WebPush: info\0')
  const keyInfo = new Uint8Array(prefix.length + uaPublicRaw.length + asPublicRaw.length)
  keyInfo.set(prefix, 0)
  keyInfo.set(uaPublicRaw, prefix.length)
  keyInfo.set(asPublicRaw, prefix.length + uaPublicRaw.length)

  const prkKey = await crypto.subtle.importKey('raw', ecdhSecret, 'HKDF', false, ['deriveBits'])
  const ikm = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: authSecret, info: keyInfo },
      prkKey,
      256,
    ),
  )

  const ikmKey = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  const cek = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('Content-Encoding: aes128gcm\0') },
      ikmKey,
      128,
    ),
  )
  const nonce = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('Content-Encoding: nonce\0') },
      ikmKey,
      96,
    ),
  )

  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt'])
  const decrypted = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, aesKey, ciphertext),
  )

  // Strip trailing 0x00 padding and final 0x02 record delimiter.
  let end = decrypted.length
  while (end > 0 && decrypted[end - 1] === 0x00) end -= 1
  expect(decrypted[end - 1]).toBe(0x02)
  return new TextDecoder().decode(decrypted.slice(0, end - 1))
}

describe('RFC 8291 / 8292 Web Push crypto', () => {
  it('encrypts aes128gcm payloads that decrypt identically on the receiver', async () => {
    const ua = await generateUaSubscription()
    const message = JSON.stringify({
      title: 'Keep your 7-day streak alive',
      body: 'Finish one habit before midnight.',
      url: '/app/habits',
    })
    const plaintext = new TextEncoder().encode(message)
    const input = new Uint8Array(plaintext.length)
    input.set(plaintext)

    const encrypted = await encryptWebPushPayload(input, ua.keys)
    const recovered = await decryptAes128Gcm(encrypted, ua.pair.privateKey, ua.pubRaw, ua.auth)
    expect(recovered).toBe(message)
  })

  it('produces a valid ES256 VAPID Authorization header verified against the public key', async () => {
    const vapid = await generateVapidPair()
    const header = await createVapidAuthHeader(
      'https://fcm.googleapis.com/fcm/send/abc-123',
      {
        publicKey: vapid.publicKey,
        privateKey: vapid.privateKey,
        subject: 'mailto:support@studentos.co.za',
      },
      1_700_000_000,
    )

    expect(header.startsWith('vapid t=')).toBe(true)
    const match = /^vapid t=([^,]+), k=(.+)$/.exec(header)
    expect(match).not.toBeNull()
    const [, jwt, keyParam] = match!
    expect(keyParam).toBe(vapid.publicKey)

    const [hPart, pPart, sPart] = jwt!.split('.')
    const parsedHeader = JSON.parse(new TextDecoder().decode(base64UrlDecode(hPart!)))
    const parsedPayload = JSON.parse(new TextDecoder().decode(base64UrlDecode(pPart!)))
    expect(parsedHeader).toEqual({ typ: 'JWT', alg: 'ES256' })
    expect(parsedPayload).toEqual({
      aud: 'https://fcm.googleapis.com',
      exp: 1_700_000_000 + 12 * 3600,
      sub: 'mailto:support@studentos.co.za',
    })

    const sigBytes = base64UrlDecode(sPart!)
    const signingInput = new TextEncoder().encode(`${hPart}.${pPart}`)
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      vapid.verifyKey,
      sigBytes,
      signingInput,
    )
    expect(ok).toBe(true)
  })
})

interface MockPushDb {
  profiles?: Record<string, PushProfileRow>
  subscriptions?: PushSubscriptionRow[]
  authUser?: { id: string } | null
  deletedSubIds: string[]
}

function makeMockClient(db: MockPushDb) {
  return {
    auth: {
      async getUser() {
        if (!db.authUser) return { data: { user: null }, error: { message: 'Invalid JWT' } }
        return { data: { user: db.authUser }, error: null }
      },
    },
    from(table: string) {
      return {
        select() {
          let filterUserId: string | undefined
          const query = {
            eq(col: string, val: string) {
              if (col === 'id' || col === 'user_id') filterUserId = val
              return query
            },
            async single() {
              if (table === 'profiles') {
                const row = filterUserId ? db.profiles?.[filterUserId] : undefined
                return row ? { data: row, error: null } : { data: null, error: { message: 'not found' } }
              }
              return { data: null, error: null }
            },
            then(resolve: (value: { data: unknown[]; error: null }) => void) {
              if (table === 'push_subscriptions') {
                const rows = (db.subscriptions ?? []).filter(
                  (s) => !filterUserId || s.user_id === filterUserId,
                )
                resolve({ data: rows, error: null })
                return
              }
              resolve({ data: [], error: null })
            },
          }
          return query
        },
        delete() {
          return {
            async in(_col: string, ids: string[]) {
              db.deletedSubIds.push(...ids)
              return { error: null }
            },
          }
        },
      }
    },
  }
}

function envOf(map: Record<string, string | undefined>) {
  return (key: string) => map[key]
}

describe('send-push Edge Function handler', () => {
  it('returns 405 on GET and 204 with CORS on OPTIONS', async () => {
    const handler = createPushHandler({
      createClient: () => makeMockClient({ deletedSubIds: [] }),
      getEnv: envOf({}),
    })

    const getRes = await handler(new Request('https://example.test/send-push', { method: 'GET' }))
    expect(getRes.status).toBe(405)

    const optRes = await handler(
      new Request('https://example.test/send-push', {
        method: 'OPTIONS',
        headers: { origin: 'http://localhost:5173' },
      }),
    )
    expect(optRes.status).toBe(204)
    expect(optRes.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173')
  })

  it('fails closed when VAPID keys or PUSH_WEBHOOK_SECRET are missing', async () => {
    const noVapid = createPushHandler({
      createClient: () => makeMockClient({ deletedSubIds: [] }),
      getEnv: envOf({ PUSH_WEBHOOK_SECRET: 'sec' }),
    })
    const res1 = await noVapid(
      new Request('https://example.test/send-push', {
        method: 'POST',
        headers: { 'x-push-secret': 'sec' },
      }),
    )
    expect(res1.status).toBe(503)

    const noWebhookSecret = createPushHandler({
      createClient: () => makeMockClient({ deletedSubIds: [] }),
      getEnv: envOf({ VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv' }),
    })
    const res2 = await noWebhookSecret(
      new Request('https://example.test/send-push', {
        method: 'POST',
        headers: { 'x-push-secret': 'sec' },
      }),
    )
    expect(res2.status).toBe(503)
  })

  it('rejects mismatched x-push-secret with 401 and no CORS headers', async () => {
    const handler = createPushHandler({
      createClient: () => makeMockClient({ deletedSubIds: [] }),
      getEnv: envOf({
        VAPID_PUBLIC_KEY: 'pub',
        VAPID_PRIVATE_KEY: 'priv',
        PUSH_WEBHOOK_SECRET: 'expected-secret',
      }),
    })

    const res = await handler(
      new Request('https://example.test/send-push', {
        method: 'POST',
        headers: { 'x-push-secret': 'wrong-secret' },
        body: JSON.stringify({ type: 'INSERT', record: {} }),
      }),
    )
    expect(res.status).toBe(401)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('delivers webhook notifications, sanitizes URLs, and prunes 410 subscriptions', async () => {
    const delivered: Array<{ sub: PushSubscriptionKeys; payload: Record<string, unknown> }> = []
    const db: MockPushDb = {
      profiles: {
        'user-1': {
          id: 'user-1',
          notification_prefs: { push_enabled: true, squads: true },
        },
      },
      subscriptions: [
        {
          id: 'sub-live',
          user_id: 'user-1',
          endpoint: 'https://push.example/live',
          p256dh: 'p256-live',
          auth: 'auth-live',
        },
        {
          id: 'sub-expired',
          user_id: 'user-1',
          endpoint: 'https://push.example/expired',
          p256dh: 'p256-exp',
          auth: 'auth-exp',
        },
      ],
      deletedSubIds: [],
    }

    const handler = createPushHandler({
      createClient: () => makeMockClient(db),
      getEnv: envOf({
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'svc',
        VAPID_PUBLIC_KEY: 'pub',
        VAPID_PRIVATE_KEY: 'priv',
        PUSH_WEBHOOK_SECRET: 'hook-secret',
      }),
      sendPush: async (sub, payload): Promise<SendWebPushResult> => {
        delivered.push({ sub, payload: payload as Record<string, unknown> })
        if (sub.endpoint.endsWith('/expired')) {
          return { ok: false, status: 410, gone: true }
        }
        return { ok: true, status: 201, gone: false }
      },
    })

    const res = await handler(
      new Request('https://example.test/send-push', {
        method: 'POST',
        headers: { 'x-push-secret': 'hook-secret', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'INSERT',
          table: 'notifications',
          record: {
            id: 'notif-1',
            user_id: 'user-1',
            kind: 'squad',
            title: 'maya cheered you on',
            body: 'Keep showing up!',
            action_url: 'https://evil.example/phish',
          },
        }),
      }),
    )

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, total: 2, sent: 1, failed: 0, pruned: 1 })
    expect(db.deletedSubIds).toEqual(['sub-expired'])
    expect(delivered[0]?.payload).toMatchObject({
      id: 'notif-1',
      title: 'maya cheered you on',
      url: '/app',
      kind: 'squad',
    })
  })

  it('skips delivery when push_enabled is false or category preference is off', async () => {
    const sendPush = async (): Promise<SendWebPushResult> => {
      throw new Error('should not send')
    }
    const db: MockPushDb = {
      profiles: {
        'u-off': { id: 'u-off', notification_prefs: { push_enabled: false, habits: true } },
        'u-cat-off': { id: 'u-cat-off', notification_prefs: { push_enabled: true, habits: false } },
      },
      subscriptions: [],
      deletedSubIds: [],
    }
    const handler = createPushHandler({
      createClient: () => makeMockClient(db),
      getEnv: envOf({
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'svc',
        VAPID_PUBLIC_KEY: 'pub',
        VAPID_PRIVATE_KEY: 'priv',
        PUSH_WEBHOOK_SECRET: 'hook-secret',
      }),
      sendPush,
    })

    for (const userId of ['u-off', 'u-cat-off']) {
      const res = await handler(
        new Request('https://example.test/send-push', {
          method: 'POST',
          headers: { 'x-push-secret': 'hook-secret', 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'INSERT',
            record: { id: 'n-1', user_id: userId, kind: 'habit', title: 'Read' },
          }),
        }),
      )
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true, skipped: 'disabled_by_prefs', sent: 0 })
    }
  })

  it('allows an authenticated user to trigger a fixed test push strictly to their own devices', async () => {
    const delivered: Array<{ sub: PushSubscriptionKeys; payload: Record<string, unknown> }> = []
    const db: MockPushDb = {
      authUser: { id: 'user-me' },
      subscriptions: [
        {
          id: 'sub-me',
          user_id: 'user-me',
          endpoint: 'https://push.example/me',
          p256dh: 'p256-me',
          auth: 'auth-me',
        },
        {
          id: 'sub-other',
          user_id: 'user-other',
          endpoint: 'https://push.example/other',
          p256dh: 'p256-other',
          auth: 'auth-other',
        },
      ],
      deletedSubIds: [],
    }

    const handler = createPushHandler({
      createClient: () => makeMockClient(db),
      getEnv: envOf({
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_ANON_KEY: 'anon',
        SUPABASE_SERVICE_ROLE_KEY: 'svc',
        VAPID_PUBLIC_KEY: 'pub',
        VAPID_PRIVATE_KEY: 'priv',
      }),
      sendPush: async (sub, payload) => {
        delivered.push({ sub, payload: payload as Record<string, unknown> })
        return { ok: true, status: 201, gone: false }
      },
    })

    const res = await handler(
      new Request('https://example.test/send-push', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid-jwt',
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'test', title: 'Attempted spoof', user_id: 'user-other' }),
      }),
    )

    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173')
    expect(await res.json()).toEqual({ ok: true, total: 1, sent: 1, failed: 0, pruned: 0 })
    expect(delivered).toHaveLength(1)
    expect(delivered[0]?.sub.endpoint).toBe('https://push.example/me')
    expect(delivered[0]?.payload.title).toBe('StudentOS')
    expect(delivered[0]?.payload.url).toBe('/app/settings')
  })
})
