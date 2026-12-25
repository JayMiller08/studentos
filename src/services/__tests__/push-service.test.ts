import { describe, expect, it } from 'vitest'
import { urlBase64ToUint8Array } from '@/services/push-service'

describe('push-service helpers', () => {
  it('decodes URL-safe base64 VAPID keys without padding into Uint8Array bytes', () => {
    // Base64url for [0x04, 0xfb, 0xff, 0x00, 0x42] -> "BPv_AEI"
    const bytes = urlBase64ToUint8Array('BPv_AEI')
    expect(Array.from(bytes)).toEqual([0x04, 0xfb, 0xff, 0x00, 0x42])
  })

  it('decodes a 65-byte uncompressed P-256 public key cleanly', () => {
    const raw = new Uint8Array(65)
    raw[0] = 0x04
    for (let i = 1; i < 65; i += 1) raw[i] = (i * 7) & 0xff
    const b64url = Buffer.from(raw)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '')

    const decoded = urlBase64ToUint8Array(b64url)
    expect(decoded.byteLength).toBe(65)
    expect(decoded[0]).toBe(0x04)
    expect(Array.from(decoded)).toEqual(Array.from(raw))
  })
})
