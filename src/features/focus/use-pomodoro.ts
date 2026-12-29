import * as React from 'react'

export type PomodoroPhase = 'focus' | 'short_break' | 'long_break'
export type TimerStatus = 'idle' | 'running' | 'paused'

export interface PomodoroSettings {
  focusMinutes: number
  shortBreakMinutes: number
  longBreakMinutes: number
  /** A long break replaces every Nth short break. */
  longBreakEvery: number
}

export const DEFAULT_POMODORO_SETTINGS: PomodoroSettings = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  longBreakEvery: 4,
}

function settingsKey(userId?: string): string {
  return userId ? `studentos.focus.${userId}.settings` : 'studentos.focus.settings'
}

function stateKey(userId?: string): string {
  return userId ? `studentos.focus.${userId}.state` : 'studentos.focus.state'
}

export interface PersistedTimerState {
  phase: PomodoroPhase
  status: TimerStatus
  /** Epoch ms when the current phase ends (running). */
  endsAt: number | null
  /** Remaining ms (paused). */
  remainingMs: number | null
  /** Planned duration captured when the phase began (immune to mid-session setting edits). */
  plannedMs: number | null
  startedAtIso: string | null
  completedFocusCount: number
  distractions: number
}

const INITIAL_STATE: PersistedTimerState = {
  phase: 'focus',
  status: 'idle',
  endsAt: null,
  remainingMs: null,
  plannedMs: null,
  startedAtIso: null,
  completedFocusCount: 0,
  distractions: 0,
}

function loadSettings(userId?: string): PomodoroSettings {
  try {
    const raw = localStorage.getItem(settingsKey(userId))
    if (!raw) return DEFAULT_POMODORO_SETTINGS
    return { ...DEFAULT_POMODORO_SETTINGS, ...(JSON.parse(raw) as Partial<PomodoroSettings>) }
  } catch {
    return DEFAULT_POMODORO_SETTINGS
  }
}

function loadState(userId?: string): PersistedTimerState {
  try {
    const raw = localStorage.getItem(stateKey(userId))
    if (!raw) return INITIAL_STATE
    return { ...INITIAL_STATE, ...(JSON.parse(raw) as Partial<PersistedTimerState>) }
  } catch {
    return INITIAL_STATE
  }
}

function writeStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Blocked or full storage must never crash the running timer.
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('studentos:focus-timer-change'))
  }
}

function phaseMinutes(phase: PomodoroPhase, settings: PomodoroSettings): number {
  if (phase === 'focus') return settings.focusMinutes
  if (phase === 'short_break') return settings.shortBreakMinutes
  return settings.longBreakMinutes
}

function chime() {
  try {
    const AudioContextCtor =
      window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioContextCtor) return
    const ctx = new AudioContextCtor()
    const oscillator = ctx.createOscillator()
    const gain = ctx.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.value = 880
    gain.gain.setValueAtTime(0.001, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.2)
    oscillator.connect(gain).connect(ctx.destination)
    oscillator.start()
    oscillator.stop(ctx.currentTime + 1.3)
    oscillator.onended = () => void ctx.close()
  } catch {
    // Sound is optional.
  }
}

export interface CompletedPhase {
  phase: PomodoroPhase
  plannedMinutes: number
  actualMinutes: number
  startedAtIso: string
  distractions: number
  completed: boolean
}

interface UsePomodoroOptions {
  userId?: string
  onPhaseComplete: (result: CompletedPhase) => void | Promise<unknown>
}

const STALE_CHIME_MS = 90_000

/**
 * Pure transition once a running phase completes.
 * Finished focus rolls straight into its break; finished breaks wait for the user.
 */
export function nextStateAfter(
  prev: PersistedTimerState,
  settings: PomodoroSettings,
): PersistedTimerState {
  const endedAt = prev.endsAt ?? Date.now()

  if (prev.phase === 'focus') {
    const completedFocusCount = prev.completedFocusCount + 1
    const breakPhase: PomodoroPhase =
      completedFocusCount % Math.max(1, settings.longBreakEvery) === 0 ? 'long_break' : 'short_break'
    const breakMs = phaseMinutes(breakPhase, settings) * 60_000
    return {
      ...prev,
      phase: breakPhase,
      status: 'running',
      endsAt: endedAt + breakMs,
      remainingMs: null,
      plannedMs: breakMs,
      startedAtIso: new Date(endedAt).toISOString(),
      completedFocusCount,
      distractions: 0,
    }
  }

  return {
    ...prev,
    phase: 'focus',
    status: 'idle',
    endsAt: null,
    remainingMs: null,
    plannedMs: null,
    startedAtIso: null,
    distractions: 0,
  }
}

export function usePomodoro({ userId, onPhaseComplete }: UsePomodoroOptions) {
  const [settings, setSettingsState] = React.useState<PomodoroSettings>(() => loadSettings(userId))
  const [state, setState] = React.useState<PersistedTimerState>(() => loadState(userId))
  const [now, setNow] = React.useState(() => Date.now())

  const stateRef = React.useRef(state)
  stateRef.current = state
  const handledEndsAtRef = React.useRef<number | null>(null)
  const onPhaseCompleteRef = React.useRef(onPhaseComplete)
  onPhaseCompleteRef.current = onPhaseComplete

  // Reload user-scoped state cleanly if the signed-in account changes.
  const prevUserIdRef = React.useRef(userId)
  React.useEffect(() => {
    if (prevUserIdRef.current === userId) return
    prevUserIdRef.current = userId
    handledEndsAtRef.current = null
    setSettingsState(loadSettings(userId))
    setState(loadState(userId))
  }, [userId])

  React.useEffect(() => {
    writeStorage(stateKey(userId), state)
  }, [state, userId])

  React.useEffect(() => {
    if (state.status !== 'running') return
    const interval = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(interval)
  }, [state.status])

  const totalMs =
    state.status !== 'idle' && state.plannedMs !== null
      ? state.plannedMs
      : phaseMinutes(state.phase, settings) * 60_000
  const remainingMs =
    state.status === 'running' && state.endsAt !== null
      ? Math.max(0, state.endsAt - now)
      : state.status === 'paused' && state.remainingMs !== null
        ? state.remainingMs
        : totalMs

  React.useEffect(() => {
    if (state.status !== 'running' || state.endsAt === null || remainingMs > 0) return
    if (handledEndsAtRef.current === state.endsAt) return
    handledEndsAtRef.current = state.endsAt

    const finishedPhase = state.phase
    const endedAt = state.endsAt
    const plannedMs = state.plannedMs ?? phaseMinutes(finishedPhase, settings) * 60_000
    const planned = Math.max(1, Math.round(plannedMs / 60_000))
    if (Date.now() - endedAt < STALE_CHIME_MS) chime()

    if (finishedPhase === 'focus') {
      void onPhaseCompleteRef.current({
        phase: finishedPhase,
        plannedMinutes: planned,
        actualMinutes: planned,
        startedAtIso: state.startedAtIso ?? new Date(endedAt - plannedMs).toISOString(),
        distractions: state.distractions,
        completed: true,
      })
    }

    setState((prev) => nextStateAfter(prev, settings))
  }, [remainingMs, state, settings])

  const start = React.useCallback(() => {
    const t = Date.now()
    setNow(t)
    setState((prev) => {
      const plannedMs =
        prev.status === 'paused' && prev.plannedMs !== null
          ? prev.plannedMs
          : phaseMinutes(prev.phase, settings) * 60_000
      const duration = prev.status === 'paused' && prev.remainingMs !== null ? prev.remainingMs : plannedMs
      return {
        ...prev,
        status: 'running',
        endsAt: t + duration,
        remainingMs: null,
        plannedMs,
        startedAtIso: prev.startedAtIso ?? new Date(t).toISOString(),
      }
    })
  }, [settings])

  const pause = React.useCallback(() => {
    setState((prev) =>
      prev.status === 'running' && prev.endsAt !== null
        ? { ...prev, status: 'paused', remainingMs: Math.max(0, prev.endsAt - Date.now()), endsAt: null }
        : prev,
    )
  }, [])

  const reset = React.useCallback(() => {
    setState((prev) => ({
      ...INITIAL_STATE,
      phase: prev.phase,
      completedFocusCount: prev.completedFocusCount,
    }))
  }, [])

  /** Skip to the next phase; computes partial completion outside setState to stay StrictMode-safe. */
  const skip = React.useCallback(() => {
    const prev = stateRef.current
    const currentNow = Date.now()
    let pending: CompletedPhase | null = null

    if (prev.phase === 'focus' && prev.status !== 'idle' && prev.startedAtIso) {
      const plannedMs = prev.plannedMs ?? phaseMinutes('focus', settings) * 60_000
      const remaining =
        prev.status === 'running' && prev.endsAt !== null
          ? Math.max(0, prev.endsAt - currentNow)
          : Math.max(0, prev.remainingMs ?? 0)
      const elapsedMs = Math.max(0, plannedMs - remaining)
      const actualMinutes = Math.floor(elapsedMs / 60_000)
      if (actualMinutes >= 1) {
        pending = {
          phase: 'focus',
          plannedMinutes: Math.max(1, Math.round(plannedMs / 60_000)),
          actualMinutes,
          startedAtIso: prev.startedAtIso,
          distractions: prev.distractions,
          completed: false,
        }
      }
    }

    const nextPhase: PomodoroPhase = prev.phase === 'focus' ? 'short_break' : 'focus'
    setState({
      ...prev,
      phase: nextPhase,
      status: 'idle',
      endsAt: null,
      remainingMs: null,
      plannedMs: null,
      startedAtIso: null,
      distractions: 0,
    })

    if (pending) {
      void onPhaseCompleteRef.current(pending)
    }
  }, [settings])

  const addDistraction = React.useCallback(() => {
    setState((prev) => ({ ...prev, distractions: prev.distractions + 1 }))
  }, [])

  const setSettings = React.useCallback(
    (next: PomodoroSettings) => {
      writeStorage(settingsKey(userId), next)
      setSettingsState(next)
    },
    [userId],
  )

  return {
    settings,
    setSettings,
    phase: state.phase,
    status: state.status,
    remainingMs,
    totalMs,
    endsAt: state.endsAt,
    startedAtIso: state.startedAtIso,
    completedFocusCount: state.completedFocusCount,
    distractions: state.distractions,
    start,
    pause,
    reset,
    skip,
    addDistraction,
  }
}
