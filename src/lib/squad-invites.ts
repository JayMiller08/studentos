import { SITE_URL } from '@/lib/site'
import {
  formatCode,
  HANDLE_PATTERN,
  normalizeCode,
  SQUAD_CODE_ALPHABET,
  SQUAD_CODE_LENGTH,
} from '@/lib/squads'

export type ParsedInvite =
  | { kind: 'profile'; handle: string }
  | { kind: 'squad_code'; code: string; by?: string }

const SQUAD_CODE_PATTERN = new RegExp(`^[${SQUAD_CODE_ALPHABET}]{${SQUAD_CODE_LENGTH}}$`)

/** Current deployment origin in browser, or configured SITE_URL in non-browser contexts. */
export function appOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin
  }
  return SITE_URL
}

/** Public handle-only profile link: `/u/<handle>`. */
export function buildProfileLink(handle: string, origin = appOrigin()): string {
  return `${origin.replace(/\/+$/, '')}/u/${encodeURIComponent(handle.trim())}`
}

/** Shareable squad invitation link: `/join/ABCD-EFGH` (+ optional `?by=<handle>`). */
export function buildSquadInviteLink(
  joinCode: string,
  byHandle?: string | null,
  origin = appOrigin(),
): string {
  const formatted = formatCode(normalizeCode(joinCode))
  const base = `${origin.replace(/\/+$/, '')}/join/${formatted}`
  const by = byHandle?.trim()
  return by ? `${base}?by=${encodeURIComponent(by)}` : base
}

/**
 * Parses anything a QR scanner or manual paste box might receive:
 *   - Profile URL: `https://.../u/<handle>` (or relative `/u/<handle>`)
 *   - Squad invite URL: `https://.../join/<code>` (with optional `?by=<handle>`)
 *   - Legacy query URL: `https://.../app/squad?join=<code>`
 *   - Bare `@handle`
 *   - Bare 8-character squad code (`ABCD-EFGH` or `ABCDEFGH`)
 */
export function parseScannedInvite(raw: string): ParsedInvite | null {
  const trimmed = raw.trim()
  if (!trimmed) return null

  // 1. Bare @handle
  if (trimmed.startsWith('@')) {
    const candidate = trimmed.slice(1).trim()
    return HANDLE_PATTERN.test(candidate) ? { kind: 'profile', handle: candidate } : null
  }

  // 2. URL (absolute or root-relative)
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('/')) {
    try {
      const url = new URL(trimmed, 'https://studentos.invalid')
      const profileMatch = url.pathname.match(/^\/u\/([^/]+)\/?$/i)
      if (profileMatch?.[1]) {
        const handle = decodeURIComponent(profileMatch[1]).trim()
        return HANDLE_PATTERN.test(handle) ? { kind: 'profile', handle } : null
      }

      const joinMatch = url.pathname.match(/^\/join\/([^/]+)\/?$/i)
      if (joinMatch?.[1]) {
        const code = normalizeCode(decodeURIComponent(joinMatch[1]))
        if (!SQUAD_CODE_PATTERN.test(code)) return null
        const byParam = url.searchParams.get('by')?.trim()
        const by = byParam && HANDLE_PATTERN.test(byParam) ? byParam : undefined
        return by ? { kind: 'squad_code', code, by } : { kind: 'squad_code', code }
      }

      if (/^\/app\/squad\/?$/i.test(url.pathname)) {
        const joinParam = url.searchParams.get('join')
        if (joinParam) {
          const code = normalizeCode(joinParam)
          return SQUAD_CODE_PATTERN.test(code) ? { kind: 'squad_code', code } : null
        }
      }
    } catch {
      return null
    }
    return null
  }

  // 3. Bare squad code (ABCD-EFGH or ABCDEFGH)
  const code = normalizeCode(trimmed)
  if (SQUAD_CODE_PATTERN.test(code)) {
    return { kind: 'squad_code', code }
  }

  return null
}

/** Shares a link via Web Share API when supported, falling back to clipboard copy. */
export async function shareOrCopyLink(options: {
  title: string
  text: string
  url: string
}): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: options.title,
        text: options.text,
        url: options.url,
      })
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return 'cancelled'
      }
      // Fall through to clipboard copy when share fails or is unsupported for this payload.
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(options.url)
      return 'copied'
    } catch {
      return 'failed'
    }
  }

  return 'failed'
}
