// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computeFocusStats } from '@/services/focus-service'
import type { StudySession } from '@/types/models'

const NOW = new Date('2026-07-23T18:00:00')

function session(startedAt: string, minutes: number, distractions = 0): StudySession {
  return {
    id: crypto.randomUUID(),
    user_id: 'user-1',
    started_at: startedAt,
    ended_at: null,
    minutes,
    source: 'pomodoro',
    module_id: null,
    assignment_id: null,
    distractions,
    notes: null,
    created_at: startedAt,
    updated_at: startedAt,
  }
}

describe('computeFocusStats', () => {
  it('buckets minutes into today / week / month', () => {
    const stats = computeFocusStats(
      [
        session('2026-07-23T09:00:00', 50), // today (Thu)
        session('2026-07-21T09:00:00', 25), // same ISO week (Tue)
        session('2026-07-05T09:00:00', 100), // same month, previous week
        session('2026-06-01T09:00:00', 999), // previous month
      ],
      NOW,
    )
    expect(stats.todayMinutes).toBe(50)
    expect(stats.weekMinutes).toBe(75)
    expect(stats.monthMinutes).toBe(175)
  })

  it('computes current and longest streaks', () => {
    const stats = computeFocusStats(
      [
        session('2026-07-23T09:00:00', 25),
        session('2026-07-22T09:00:00', 25),
        session('2026-07-21T09:00:00', 25),
        // gap on the 20th
        session('2026-07-16T09:00:00', 25),
        session('2026-07-15T09:00:00', 25),
        session('2026-07-14T09:00:00', 25),
        session('2026-07-13T09:00:00', 25),
      ],
      NOW,
    )
    expect(stats.currentStreakDays).toBe(3)
    expect(stats.longestStreakDays).toBe(4)
  })

  it('lets the current streak survive an unlogged today', () => {
    const stats = computeFocusStats(
      [session('2026-07-22T09:00:00', 25), session('2026-07-21T09:00:00', 25)],
      NOW,
    )
    expect(stats.currentStreakDays).toBe(2)
  })

  it('totals distractions', () => {
    const stats = computeFocusStats(
      [session('2026-07-23T09:00:00', 25, 2), session('2026-07-22T09:00:00', 25, 3)],
      NOW,
    )
    expect(stats.totalDistractions).toBe(5)
  })
})

describe('focusService.logSession', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.resetModules()
  })

  it('persists pomodoro and deep work sessions in demo mode', async () => {
    vi.doMock('@/lib/supabase', () => ({ supabase: null, isSupabaseConfigured: false }))
    const { focusService } = await import('@/services/focus-service')
    const { localDb } = await import('@/lib/local-db')

    const startedAt = '2026-12-31T10:00:00.000Z'
    const pomo = await focusService.logSession('u1', {
      startedAt,
      minutes: 25,
      source: 'pomodoro',
      distractions: 1,
      pomodoro: { kind: 'focus', plannedMinutes: 25, completed: true },
    })
    const deep = await focusService.logSession('u1', {
      startedAt: '2026-12-31T11:00:00.000Z',
      minutes: 45,
      source: 'deep_work',
      distractions: 0,
    })

    const sessions = await focusService.listSessions('u1')
    expect(sessions.map((s) => s.id)).toEqual([deep.id, pomo.id])
    expect(localDb.list('pomodoro_sessions')).toHaveLength(1)
  })

  it('delegates to log_focus_session RPC with exact parameter names in Supabase mode', async () => {
    const calls: Array<{ name: string; args: Record<string, unknown> }> = []
    const row = session('2026-12-31T10:00:00.000Z', 25, 1)
    const client = {
      rpc: async (name: string, args: Record<string, unknown>) => {
        calls.push({ name, args })
        return { data: [row], error: null }
      },
    }
    vi.doMock('@/lib/supabase', () => ({ supabase: client, isSupabaseConfigured: true }))
    const { focusService } = await import('@/services/focus-service')

    const saved = await focusService.logSession('u1', {
      startedAt: '2026-12-31T10:00:00.000Z',
      minutes: 25,
      source: 'pomodoro',
      distractions: 1,
      pomodoro: { kind: 'focus', plannedMinutes: 25, completed: true },
    })

    expect(saved).toEqual(row)
    expect(calls).toEqual([
      {
        name: 'log_focus_session',
        args: {
          p_started_at: '2026-12-31T10:00:00.000Z',
          p_minutes: 25,
          p_source: 'pomodoro',
          p_distractions: 1,
          p_pomodoro_kind: 'focus',
          p_planned_minutes: 25,
          p_completed: true,
        },
      },
    ])
  })
})
