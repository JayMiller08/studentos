import {
  differenceInCalendarDays,
  isSameDay,
  isSameMonth,
  isSameWeek,
  parseISO,
  subDays,
} from 'date-fns'
import { supabase } from '@/lib/supabase'
import { toDateKey } from '@/lib/utils'
import { byUser, rpc, table } from '@/services/db'
import type { PomodoroSession, StudySession, StudySessionSource } from '@/types/models'

const studySessions = () => table<StudySession>('study_sessions')
const pomodoroSessions = () => table<PomodoroSession>('pomodoro_sessions')

export interface FocusStats {
  todayMinutes: number
  weekMinutes: number
  monthMinutes: number
  totalSessions: number
  totalDistractions: number
  longestStreakDays: number
  currentStreakDays: number
}

export function computeFocusStats(sessions: StudySession[], now = new Date()): FocusStats {
  let todayMinutes = 0
  let weekMinutes = 0
  let monthMinutes = 0
  let totalDistractions = 0

  const activeDays = new Set<string>()
  for (const session of sessions) {
    const startedAt = parseISO(session.started_at)
    if (session.minutes > 0) activeDays.add(toDateKey(startedAt))
    if (isSameDay(startedAt, now)) todayMinutes += session.minutes
    if (isSameWeek(startedAt, now, { weekStartsOn: 1 })) weekMinutes += session.minutes
    if (isSameMonth(startedAt, now)) monthMinutes += session.minutes
    totalDistractions += session.distractions
  }

  const sortedDays = [...activeDays].sort()
  let longest = 0
  let run = 0
  let previous: Date | null = null
  for (const dayKey of sortedDays) {
    const day = parseISO(dayKey)
    run = previous && differenceInCalendarDays(day, previous) === 1 ? run + 1 : 1
    longest = Math.max(longest, run)
    previous = day
  }

  let current = 0
  let cursor = now
  if (!activeDays.has(toDateKey(cursor))) cursor = subDays(cursor, 1)
  while (activeDays.has(toDateKey(cursor))) {
    current += 1
    cursor = subDays(cursor, 1)
  }

  return {
    todayMinutes,
    weekMinutes,
    monthMinutes,
    totalSessions: sessions.length,
    totalDistractions,
    longestStreakDays: longest,
    currentStreakDays: current,
  }
}

export interface LogSessionInput {
  startedAt: string
  minutes: number
  source: StudySessionSource
  distractions?: number
  pomodoro?: {
    kind: 'focus' | 'short_break' | 'long_break'
    plannedMinutes: number
    completed: boolean
  }
}

export const focusService = {
  async listSessions(userId: string): Promise<StudySession[]> {
    return studySessions().list({
      filters: byUser(userId),
      orderBy: { column: 'started_at', ascending: false },
    })
  },

  /**
   * Persist a finished focus block atomically:
   * - Supabase mode: single `log_focus_session` RPC inserts `study_sessions`
   *   and optional `pomodoro_sessions` in one transaction.
   * - Demo mode: inserts into localDb.
   */
  async logSession(userId: string, input: LogSessionInput): Promise<StudySession> {
    if (supabase) {
      const [row] = await rpc<StudySession>('log_focus_session', {
        p_started_at: input.startedAt,
        p_minutes: input.minutes,
        p_source: input.source,
        p_distractions: input.distractions ?? 0,
        p_pomodoro_kind: input.pomodoro?.kind ?? null,
        p_planned_minutes: input.pomodoro?.plannedMinutes ?? null,
        p_completed: input.pomodoro?.completed ?? null,
      })
      if (!row) throw new Error('log_focus_session returned nothing')
      return row
    }

    const session = await studySessions().insert({
      user_id: userId,
      started_at: input.startedAt,
      ended_at: new Date().toISOString(),
      minutes: input.minutes,
      source: input.source,
      module_id: null,
      assignment_id: null,
      distractions: input.distractions ?? 0,
      notes: null,
    })

    if (input.pomodoro) {
      await pomodoroSessions().insert({
        user_id: userId,
        study_session_id: session.id,
        kind: input.pomodoro.kind,
        planned_minutes: input.pomodoro.plannedMinutes,
        actual_minutes: input.minutes,
        completed: input.pomodoro.completed,
        started_at: input.startedAt,
      })
    }

    return session
  },
}
