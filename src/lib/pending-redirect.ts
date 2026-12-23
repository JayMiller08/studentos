const STORAGE_KEY = 'studentos.pending_redirect'

function isSafePath(path: string | null | undefined): path is string {
  return Boolean(path && path.startsWith('/') && !path.startsWith('//'))
}

/** Stores a safe in-app redirect path across sign-in, sign-up, OAuth, and onboarding. */
export function setPendingRedirect(path: string): void {
  if (!isSafePath(path)) return
  try {
    sessionStorage.setItem(STORAGE_KEY, path)
  } catch {
    // Storage unavailable (private mode / quota).
  }
}

/** Reads the pending redirect without clearing it. */
export function peekPendingRedirect(): string | null {
  try {
    const value = sessionStorage.getItem(STORAGE_KEY)
    return isSafePath(value) ? value : null
  } catch {
    return null
  }
}

/** Reads and clears the pending redirect so it is consumed once. */
export function takePendingRedirect(): string | null {
  const value = peekPendingRedirect()
  try {
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // Ignore storage errors.
  }
  return value
}
