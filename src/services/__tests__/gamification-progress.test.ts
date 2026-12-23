// @vitest-environment jsdom
import { subDays } from 'date-fns'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toDateKey } from '@/lib/utils'
import type { Profile } from '@/types/models'

const USER = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'

const profile = (overrides: Partial<Profile> = {}): Profile =>
  ({
    id: USER,
    email: 'demo@uni.test',
    xp: 0,
    level: 1,
    current_streak: 0,
    longest_streak: 0,
    last_active_date: null,
    streak_freezes: 1,
    timezone: 'UTC',
    ...overrides,
  }) as Profile

beforeEach(() => {
  localStorage.clear()
  vi.resetModules()
})

async function demo(start: Partial<Profile> = {}) {
  vi.doMock('@/lib/supabase', () => ({ supabase: null, isSupabaseConfigured: false }))
  const service = await import('@/services/gamification-service')
  const { localDb } = await import('@/lib/local-db')
  localDb.insert('profiles', profile(start) as unknown as Record<string, unknown>)
  type Row = { id: string; created_at: string; updated_at: string; [key: string]: unknown }
  const insert = (table: string, values: Record<string, unknown>) => localDb.insert<Row>(table, values)
  const me = () => localDb.get<Row & Profile>('profiles', USER)!
  const ledger = () => localDb.list<Row>('xp_ledger', { filters: [{ column: 'user_id', op: 'eq', value: USER }] })
  return { ...service, localDb, insert, me, ledger }
}

describe('demo mode: record_activity, locally', () => {
  it('pays a completed pomodoro once and refuses abandoned/foreign ones', async () => {
    const { gamificationService, insert, me } = await demo()
    const done = insert('study_sessions', { user_id: USER, minutes: 25 })
    insert('pomodoro_sessions', { user_id: USER, study_session_id: done.id, kind: 'focus', completed: true })
    const theirs = insert('study_sessions', { user_id: OTHER, minutes: 25 })
    insert('pomodoro_sessions', { user_id: OTHER, study_session_id: theirs.id, kind: 'focus', completed: true })

    expect((await gamificationService.recordActivity(USER, 'pomodoro_completed', done.id)).awarded).toBe(5)
    expect((await gamificationService.recordActivity(USER, 'pomodoro_completed', done.id)).awarded).toBe(0)
    await expect(gamificationService.recordActivity(USER, 'pomodoro_completed', theirs.id)).rejects.toThrow()
    expect(me().xp).toBe(5)
  })

  it('prevents double-paying a habit via extra colon segments', async () => {
    const { gamificationService, insert, me } = await demo()
    const today = toDateKey(new Date())
    const habit = insert('habits', { user_id: USER, name: 'Read' })
    insert('habit_logs', { user_id: USER, habit_id: habit.id, log_date: today })

    expect((await gamificationService.recordActivity(USER, 'habit_completed', `${habit.id}:${today}`)).awarded).toBe(5)
    await expect(
      gamificationService.recordActivity(USER, 'habit_completed', `${habit.id}:${today}:extra`),
    ).rejects.toThrow()
    expect(me().xp).toBe(5)
  })

  it('advances the streak on habit completion', async () => {
    const { gamificationService, insert, me } = await demo({
      current_streak: 4,
      longest_streak: 4,
      last_active_date: toDateKey(subDays(new Date(), 1)),
    })
    const today = toDateKey(new Date())
    const habit = insert('habits', { user_id: USER, name: 'Stretch' })
    insert('habit_logs', { user_id: USER, habit_id: habit.id, log_date: today })

    const res = await gamificationService.recordActivity(USER, 'habit_completed', `${habit.id}:${today}`)
    expect(res.streak?.patch.current_streak).toBe(5)
    expect(me().current_streak).toBe(5)
  })

  it('unlocks focus-10h from Deep Work study_session events', async () => {
    const { gamificationService, insert } = await demo()
    const session = insert('study_sessions', { user_id: USER, minutes: 600, source: 'deep_work' })
    const result = await gamificationService.award(USER, profile(), 'study_session', session.id)
    expect(result.unlockedBadges.map((b) => b.id)).toContain('focus-10h')
  })

  it('stops paying at the rolling 24h cap', async () => {
    const { gamificationService, ACTIVITY_RULES, insert, me } = await demo()
    const { amount, dailyCap } = ACTIVITY_RULES.pomodoro_completed
    for (let i = 0; i < dailyCap + 2; i += 1) {
      const s = insert('study_sessions', { user_id: USER, minutes: 25 })
      insert('pomodoro_sessions', { user_id: USER, study_session_id: s.id, kind: 'focus', completed: true })
      await gamificationService.recordActivity(USER, 'pomodoro_completed', s.id)
    }
    expect(me().xp).toBe(amount * dailyCap)
  })
})

describe('with Supabase', () => {
  it('calls record_activity RPC and never writes profiles directly', async () => {
    const calls: Array<{ kind: string; name?: string; table?: string; op?: string; args?: unknown }> = []
    const client = {
      rpc: async (name: string, args: unknown) => {
        calls.push({ kind: 'rpc', name, args })
        return {
          data: [
            {
              awarded: 5,
              total_xp: 5,
              new_level: 1,
              streak: 1,
              best_streak: 1,
              freezes: 1,
              active_on: '2026-12-23',
              used_freeze: false,
              earned_freeze: false,
              streak_changed: true,
            },
          ],
          error: null,
        }
      },
      from: (table: string) => {
        const builder: Record<string, unknown> = {
          select: () => {
            calls.push({ kind: 'from', table, op: 'select' })
            return builder
          },
          eq: () => builder,
          range: () => builder,
          then: (resolve: (value: unknown) => unknown) => resolve({ data: [], count: 0, error: null }),
        }
        return builder
      },
    }
    vi.doMock('@/lib/supabase', () => ({ supabase: client, isSupabaseConfigured: true }))
    const { gamificationService } = await import('@/services/gamification-service')
    const res = await gamificationService.award(USER, profile(), 'habit_completed', 'h1:2026-12-23')
    expect(calls[0]).toEqual({
      kind: 'rpc',
      name: 'record_activity',
      args: { p_event: 'habit_completed', p_source_id: 'h1:2026-12-23' },
    })
    expect(calls.some((c) => c.table === 'profiles')).toBe(false)
    expect(res.xpGained).toBe(5)
  })
})

describe('hidden achievements (demo mode)', () => {
  it('unlocks night-owl and deep-work-marathon from qualifying focus sessions', async () => {
    const { gamificationService, insert } = await demo()
    const lateNight = new Date()
    lateNight.setHours(23, 30, 0, 0)
    const session = insert('study_sessions', {
      user_id: USER,
      minutes: 95,
      source: 'deep_work',
      started_at: lateNight.toISOString(),
      distractions: 0,
    })
    const result = await gamificationService.award(USER, profile(), 'study_session', session.id)
    const ids = result.unlockedBadges.map((b) => b.id)
    expect(ids).toContain('night-owl')
    expect(ids).toContain('deep-work-marathon')
  })

  it('unlocks habit-architect when 5 active habits exist', async () => {
    const { gamificationService, insert } = await demo()
    for (let i = 0; i < 5; i += 1) {
      insert('habits', { user_id: USER, name: `Habit ${i}`, archived: false })
    }
    const res = await gamificationService.syncBadges(USER, profile(), ['habits'])
    expect(res.unlockedBadges.map((b) => b.id)).toContain('habit-architect')
  })

  it('unlocks squad-founder, cheerleader, and crowd-favorite via social activity', async () => {
    const { gamificationService, insert } = await demo()
    insert('squad_members', { squad_id: 's1', user_id: USER, handle: 'me', role: 'owner' })
    for (let i = 0; i < 3; i += 1) {
      insert('profile_kudos', { sender_user_id: USER, recipient_user_id: `peer-${i}`, kind: 'fire' })
    }
    for (let i = 0; i < 5; i += 1) {
      insert('profile_kudos', { sender_user_id: `fan-${i}`, recipient_user_id: USER, kind: 'clap' })
    }
    const res = await gamificationService.syncBadges(USER, profile(), ['social'])
    const ids = res.unlockedBadges.map((b) => b.id)
    expect(ids).toContain('squad-founder')
    expect(ids).toContain('cheerleader')
    expect(ids).toContain('crowd-favorite')
  })
})
