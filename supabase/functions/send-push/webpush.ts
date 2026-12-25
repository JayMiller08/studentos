/**
 * Zero-dependency Web Push (RFC 8291 `aes128gcm` + RFC 8292 VAPID ES256)
 * built purely on the standard Web Crypto API (`crypto.subtle`).
 *
 * Works identically in Supabase Edge Functions (Deno) and Node 22+ (Vitest)
 * without Node polyfills or third-party crypto packages.
 */

export interface PushSubscriptionKeys {
  endpoint: string
  p256dh: string
  auth: string
}

export interface VapidConfig {
  publicKey: string
  privateKey: string
  subject: string
}

export interface SendWebPushOptions {
  ttl?: number
  urgency?: 'very-low' | 'low' | 'normal' | 'high'
  topic?: string
}

export interface SendWebPushResult {
  ok: boolean
  status: number
  gone: boolean
  error?: string
}

export interface EncryptOptions {
  salt?: Uint8Array<ArrayBuffer>
  senderKeyPair?: CryptoKeyPair
  recordSize?: number
}

const textEncoder = new TextEncoder()

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function base64UrlDecode(input: string): Uint8Array<ArrayBuffer> {
  const normalized = input.trim().replace(/-/g, '+').replace(/_/g, '/')
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4))
  const binary = atob(normalized + pad)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array<ArrayBuffer> {
  let total = 0
  for (const arr of arrays) total += arr.length
  const out = new Uint8Array(total)
  let offset = 0
  for (const arr of arrays) {
    out.set(arr, offset)
    offset += arr.length
  }
  return out
}

function encodeText(value: string): Uint8Array<ArrayBuffer> {
  const raw = textEncoder.encode(value)
  const out = new Uint8Array(raw.length)
  out.set(raw)
  return out
}

async function hkdfDerive(
  ikm: Uint8Array<ArrayBuffer>,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  lengthBytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    key,
    lengthBytes * 8,
  )
  return new Uint8Array(bits)
}

/**
 * Encrypts a push message payload per RFC 8291 (`aes128gcm` content coding).
 */
export async function encryptWebPushPayload(
  plaintext: Uint8Array<ArrayBuffer>,
  subscription: Pick<PushSubscriptionKeys, 'p256dh' | 'auth'>,
  options?: EncryptOptions,
): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublicBytes = base64UrlDecode(subscription.p256dh)
  if (uaPublicBytes.length !== 65 || uaPublicBytes[0] !== 0x04) {
    throw new Error('Invalid p256dh public key (expected 65-byte uncompressed P-256 point)')
  }

  const authSecret = base64UrlDecode(subscription.auth)
  if (authSecret.length !== 16) {
    throw new Error('Invalid push auth secret (expected 16 bytes)')
  }

  const uaPublicKey = await crypto.subtle.importKey(
    'raw',
    uaPublicBytes,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  )

  const senderKeyPair =
    options?.senderKeyPair ??
    (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']))

  const asPublicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', senderKeyPair.publicKey))
  const ecdhBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: uaPublicKey },
    senderKeyPair.privateKey,
    256,
  )
  const ecdhSecret = new Uint8Array(ecdhBits)

  // RFC 8291 Section 3.3: IKM = HKDF(salt = auth_secret, ikm = ecdh_secret, info = "WebPush: info\0" || ua_public || as_public, L = 32)
  const keyInfo = concatBytes(encodeText('WebPush: info\0'), uaPublicBytes, asPublicRaw)
  const ikm = await hkdfDerive(ecdhSecret, authSecret, keyInfo, 32)

  const salt = options?.salt ?? crypto.getRandomValues(new Uint8Array(16))

  // RFC 8188 Section 2.2 & 2.3: derive CEK (16 bytes) and NONCE (12 bytes)
  const cek = await hkdfDerive(ikm, salt, encodeText('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdfDerive(ikm, salt, encodeText('Content-Encoding: nonce\0'), 12)

  // Single final record: plaintext || 0x02 delimiter (no extra zero padding needed).
  const padded = concatBytes(plaintext, new Uint8Array([0x02]))

  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, aesKey, padded),
  )

  const recordSize = options?.recordSize ?? 4096
  const header = new Uint8Array(16 + 4 + 1 + asPublicRaw.length)
  header.set(salt, 0)
  const view = new DataView(header.buffer)
  view.setUint32(16, recordSize, false)
  header[20] = asPublicRaw.length
  header.set(asPublicRaw, 21)

  return concatBytes(header, encrypted)
}

/**
 * Builds the RFC 8292 `Authorization: vapid t=<jwt>, k=<publicKey>` header.
 */
export async function createVapidAuthHeader(
  endpoint: string,
  vapid: VapidConfig,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<string> {
  const parsed = new URL(endpoint)
  if (parsed.protocol !== 'https:') {
    throw new Error('Push subscription endpoint must use https://')
  }

  const pubBytes = base64UrlDecode(vapid.publicKey)
  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
    throw new Error('Invalid VAPID_PUBLIC_KEY (expected 65-byte uncompressed P-256 point)')
  }

  const privBytes = base64UrlDecode(vapid.privateKey)
  if (privBytes.length !== 32) {
    throw new Error('Invalid VAPID_PRIVATE_KEY (expected 32-byte raw P-256 scalar)')
  }

  const signingKey = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x: base64UrlEncode(pubBytes.slice(1, 33)),
      y: base64UrlEncode(pubBytes.slice(33, 65)),
      d: base64UrlEncode(privBytes),
      ext: true,
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  )

  const jwtHeader = base64UrlEncode(encodeText(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const jwtPayload = base64UrlEncode(
    encodeText(
      JSON.stringify({
        aud: parsed.origin,
        exp: nowSeconds + 12 * 60 * 60,
        sub: vapid.subject,
      }),
    ),
  )

  const signingInput = encodeText(`${jwtHeader}.${jwtPayload}`)
  // Web Crypto ECDSA signatures are already IEEE P1363 raw (r || s), matching JWT ES256.
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signingKey, signingInput),
  )

  const jwt = `${jwtHeader}.${jwtPayload}.${base64UrlEncode(signature)}`
  return `vapid t=${jwt}, k=${vapid.publicKey.trim()}`
}

/**
 * Encrypts and delivers a single Web Push notification.
 */
export async function sendWebPush(
  subscription: PushSubscriptionKeys,
  payload: unknown,
  vapid: VapidConfig,
  fetchImpl: typeof fetch = fetch,
  options?: SendWebPushOptions,
): Promise<SendWebPushResult> {
  const plaintext = encodeText(JSON.stringify(payload))
  if (plaintext.byteLength > 3800) {
    throw new Error('Push payload exceeds safe 3800-byte limit')
  }

  const body = await encryptWebPushPayload(plaintext, subscription)
  const authorization = await createVapidAuthHeader(subscription.endpoint, vapid)

  const headers: Record<string, string> = {
    Authorization: authorization,
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    TTL: String(options?.ttl ?? 86400),
    Urgency: options?.urgency ?? 'normal',
  }

  if (options?.topic && /^[A-Za-z0-9_-]{1,32}$/.test(options.topic)) {
    headers.Topic = options.topic
  }

  const response = await fetchImpl(subscription.endpoint, {
    method: 'POST',
    headers,
    body,
  })

  if (response.status === 404 || response.status === 410) {
    return { ok: false, status: response.status, gone: true }
  }

  if (!response.ok) {
    let detail = ''
    try {
      detail = (await response.text()).slice(0, 200)
    } catch {
      // Ignore unreadable body.
    }
    return { ok: false, status: response.status, gone: false, error: detail || `HTTP ${response.status}` }
  }

  return { ok: true, status: response.status, gone: false }
}
