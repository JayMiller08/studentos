#!/usr/bin/env node
/**
 * Generates a P-256 VAPID keypair for Web Push (RFC 8292) plus a random
 * PUSH_WEBHOOK_SECRET for Supabase Database Webhooks — zero dependencies.
 *
 * Usage:
 *   node scripts/generate-vapid-keys.mjs
 */
import { randomBytes, webcrypto } from 'node:crypto'

const { subtle } = webcrypto

function toBase64Url(bytes) {
  return Buffer.from(bytes)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
}

const keyPair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
  'sign',
  'verify',
])

const publicRaw = new Uint8Array(await subtle.exportKey('raw', keyPair.publicKey))
const privateJwk = await subtle.exportKey('jwk', keyPair.privateKey)
const publicKey = toBase64Url(publicRaw)
const privateKey = privateJwk.d
const webhookSecret = randomBytes(24).toString('hex')

console.log(
  JSON.stringify(
    {
      VITE_VAPID_PUBLIC_KEY: publicKey,
      VAPID_PUBLIC_KEY: publicKey,
      VAPID_PRIVATE_KEY: privateKey,
      PUSH_WEBHOOK_SECRET: webhookSecret,
    },
    null,
    2,
  ),
)
