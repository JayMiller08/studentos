import * as React from 'react'

function stateKey(userId?: string): string {
  return userId ? `studentos.focus.${userId}.deepwork` : 'studentos.focus.deepwork'
}

/** A timer still running after 12 hours is treated as abandoned, not logged. */
export const DEEP_WORK_STALE_AFTER_MS = 12 * 60 * 60 * 1000

interface PersistedDeepWork {
  startedAt: number | null
  distractions: number
}

const IDLE: PersistedDeepWork = { startedAt: null, distractions: 0 }

export interface FinishedDeepWork {
  startedAtIso: string
  minutes: number
  distractions: number
  staleDropped?: boolean
}

function loadState(userId?: string): { state: PersistedDeepWork; staleDropped: boolean } {
  try {
    const raw = localStorage.getItem(stateKey(userId))
    if (!raw) return { state: IDLE, staleDropped: false }
    const parsed = { ...IDLE, ...(JSON.parse(raw) as Partial<PersistedDeepWork>) }
    if (typeof parsed.startedAt !== 'number') return { state: IDLE, staleDropped: false }
    if (Date.now() - parsed.startedAt > DEEP_WORK_STALE_AFTER_MS) {
      return { state: IDLE, staleDropped: true }
    }
    return { state: parsed, staleDropped: false }
  } catch {
    return { state: IDLE, staleDropped: false }
  }
}

export function useDeepWork(userId?: string) {
  const [initial] = React.useState(() => loadState(userId))
  const [state, setState] = React.useState<PersistedDeepWork>(initial.state)
  const [now, setNow] = React.useState(() => Date.now())
  const prevUserIdRef = React.useRef(userId)

  React.useEffect(() => {
    if (prevUserIdRef.current === userId) return
    prevUserIdRef.current = userId
    setState(loadState(userId).state)
  }, [userId])

  React.useEffect(() => {
    try {
      localStorage.setItem(stateKey(userId), JSON.stringify(state))
    } catch {
      // Blocked or full storage must not crash the running timer.
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('studentos:focus-timer-change'))
    }
  }, [state, userId])

  React.useEffect(() => {
    if (state.startedAt === null) return
    const interval = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(interval)
  }, [state.startedAt])

  const elapsedMs = state.startedAt === null ? 0 : Math.max(0, now - state.startedAt)

  const start = React.useCallback(() => {
    const t = Date.now()
    setNow(t)
    setState({ startedAt: t, distractions: 0 })
  }, [])

  /** Peek the finished session without clearing state yet (lets caller await persistence). */
  const snapshot = React.useCallback((): FinishedDeepWork | null => {
    if (state.startedAt === null) return null
    const elapsed = Math.max(0, Date.now() - state.startedAt)
    if (elapsed > DEEP_WORK_STALE_AFTER_MS) {
      return {
        startedAtIso: new Date(state.startedAt).toISOString(),
        minutes: 0,
        distractions: state.distractions,
        staleDropped: true,
      }
    }
    return {
      startedAtIso: new Date(state.startedAt).toISOString(),
      // Floor so sessions under 60 seconds strictly yield 0 and are never logged.
      minutes: Math.floor(elapsed / 60_000),
      distractions: state.distractions,
    }
  }, [state])

  const clear = React.useCallback(() => {
    setState(IDLE)
  }, [])

  /** End the session and clear state immediately (returns null if idle). */
  const stop = React.useCallback((): FinishedDeepWork | null => {
    const finished = snapshot()
    if (!finished) return null
    setState(IDLE)
    return finished
  }, [snapshot])

  const addDistraction = React.useCallback(() => {
    setState((prev) => ({ ...prev, distractions: prev.distractions + 1 }))
  }, [])

  return {
    isRunning: state.startedAt !== null,
    startedAtIso: state.startedAt !== null ? new Date(state.startedAt).toISOString() : null,
    elapsedMs,
    distractions: state.distractions,
    staleSessionDropped: initial.staleDropped,
    start,
    stop,
    snapshot,
    clear,
    addDistraction,
  }
}
