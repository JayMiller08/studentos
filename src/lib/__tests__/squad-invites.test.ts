import { describe, expect, it } from 'vitest'
import { qrSvgPath } from '@/lib/qr-card'
import {
  buildProfileLink,
  buildSquadInviteLink,
  parseScannedInvite,
} from '@/lib/squad-invites'

describe('squad-invites URL helpers', () => {
  it('builds clean profile and squad invite links', () => {
    expect(buildProfileLink('night_owl', 'https://studentos.co.za')).toBe(
      'https://studentos.co.za/u/night_owl',
    )
    expect(buildSquadInviteLink('abcdefgh', 'night_owl', 'https://studentos.co.za')).toBe(
      'https://studentos.co.za/join/ABCD-EFGH?by=night_owl',
    )
    expect(buildSquadInviteLink('abcd-efgh', null, 'https://studentos.co.za/')).toBe(
      'https://studentos.co.za/join/ABCD-EFGH',
    )
  })

  it('parses all supported QR / paste formats', () => {
    expect(parseScannedInvite('https://studentos.co.za/u/zola_dev')).toEqual({
      kind: 'profile',
      handle: 'zola_dev',
    })
    expect(parseScannedInvite('/u/night_owl')).toEqual({
      kind: 'profile',
      handle: 'night_owl',
    })
    expect(parseScannedInvite('@zola_dev')).toEqual({
      kind: 'profile',
      handle: 'zola_dev',
    })
    expect(parseScannedInvite('https://studentos.co.za/join/ABCD-EFGH?by=thandi_m')).toEqual({
      kind: 'squad_code',
      code: 'ABCDEFGH',
      by: 'thandi_m',
    })
    expect(parseScannedInvite('https://studentos.co.za/app/squad?join=abcd-efgh')).toEqual({
      kind: 'squad_code',
      code: 'ABCDEFGH',
    })
    expect(parseScannedInvite('abcd efgh')).toEqual({
      kind: 'squad_code',
      code: 'ABCDEFGH',
    })
  })

  it('rejects unrelated URLs, bad handles, and codes with ambiguous characters', () => {
    expect(parseScannedInvite('')).toBeNull()
    expect(parseScannedInvite('https://evil.example/phish')).toBeNull()
    expect(parseScannedInvite('https://studentos.co.za/u/a!')).toBeNull()
    expect(parseScannedInvite('@ab')).toBeNull()
    // 0/O/1/I/L are excluded from SQUAD_CODE_ALPHABET
    expect(parseScannedInvite('0000-1111')).toBeNull()
    expect(parseScannedInvite('https://studentos.co.za/join/OOOO-IIII')).toBeNull()
  })

  it('generates valid SVG path geometry for QR codes', () => {
    const qr = qrSvgPath('https://studentos.co.za/u/night_owl')
    expect(qr.size).toBeGreaterThanOrEqual(21)
    expect(qr.path.startsWith('M')).toBe(true)
    expect(qr.path).toContain('h1v1h-1z')
  })
})
