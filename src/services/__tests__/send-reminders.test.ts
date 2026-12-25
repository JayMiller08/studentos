import { describe, expect, it } from 'vitest'
import {
  createRemindersHandler,
  type ReminderHabitLogRow,
  type ReminderHabitRow,
  type ReminderNotificationRow,
  type ReminderProfileRow,
} from '../../../supabase/functions/send-reminders/logic.ts'

interface MockTables {
  profiles?: ReminderProfileRow[]
  habits?: ReminderHabitRow[]
  habit_logs?: ReminderHabitLogRow[]
  notifications?: ReminderNotificationRow[]
}

function makeMockClient(tables: MockTables, inserted: Array<Record<string, unknown>>) {
  return {
    from(table: string) {
      const state = {
        select() {
          const query = {
            eq() {
              return query
            },
            gte() {
              return query
            },
            in() {
              return query
            },
            then(resolve: (value: { data: unknown[]; error: null }) => void) {
              const data = (tables[table as keyof MockTables] ?? []) as unknown[]
              resolve({ data, error: null })
            },
          }
          return query
        },
        async insert(rows: Array<Record<string, unknown>>) {
          inserted.push(...rows)
          return { error: null }
        },
      }
      return state
    },
  }
}

function envOf(map: Record<string, string | undefined>) {
  return (key: string) => map[key]
}

describe('send-reminders Edge Function handler', () => {
  it('returns 405 on GET with no CORS headers', async () => {
    const handler = createRemindersHandler({
      createClient: () => makeMockClient({}, []),
      getEnv: envOf({ CRON_SECRET: 'secret-123' }),
    })

    const res = await handler(new Request('https://example.test/send-reminders', { method: 'GET' }))
    expect(res.status).toBe(405)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
    expect(await res.json()).toEqual({ error: 'Method not allowed' })
  })

  it('fails closed with 503 when CRON_SECRET is unset', async () => {
    const handler = createRemindersHandler({
      createClient: () => makeMockClient({}, []),
      getEnv: envOf({}),
    })

    const res = await handler(new Request('https://example.test/send-reminders', { method: 'POST' }))
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'CRON_SECRET is not configured' })
  })

  it('returns 401 when x-cron-secret does not match', async () => {
    const handler = createRemindersHandler({
      createClient: () => makeMockClient({}, []),
      getEnv: envOf({ CRON_SECRET: 'correct-secret' }),
    })

    const res = await handler(
      new Request('https://example.test/send-reminders', {
        method: 'POST',
        headers: { 'x-cron-secret': 'wrong-secret' },
      }),
    )
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Unauthorized' })
  })

  it('batches streak-at-risk and daily habit reminders while respecting prefs and 24h dedupe', async () => {
    // Fixed instant: 2026-12-23T17:00:00Z
    // - Africa/Johannesburg (UTC+2) -> 2026-12-23 19:00 (evening streak window)
    // - America/Los_Angeles (UTC-8) -> 2026-12-23 09:00 (morning habit window)
    const now = new Date('2026-12-23T17:00:00.000Z')
    const inserted: Array<Record<string, unknown>> = []

    const tables: MockTables = {
      profiles: [
        {
          id: 'u-streak-due',
          timezone: 'Africa/Johannesburg',
          current_streak: 7,
          last_active_date: '2026-12-22',
          notification_prefs: { streaks: true, habits: true },
        },
        {
          id: 'u-streak-opted-out',
          timezone: 'Africa/Johannesburg',
          current_streak: 5,
          last_active_date: '2026-12-22',
          notification_prefs: { streaks: false },
        },
        {
          id: 'u-streak-deduped',
          timezone: 'Africa/Johannesburg',
          current_streak: 4,
          last_active_date: '2026-12-22',
          notification_prefs: { streaks: true },
        },
        {
          id: 'u-habit-due',
          timezone: 'America/Los_Angeles',
          current_streak: 3,
          last_active_date: '2026-12-22',
          notification_prefs: { habits: true },
        },
        {
          id: 'u-habit-opted-out',
          timezone: 'America/Los_Angeles',
          current_streak: 2,
          last_active_date: '2026-12-22',
          notification_prefs: { habits: false },
        },
        {
          id: 'u-habit-deduped',
          timezone: 'America/Los_Angeles',
          current_streak: 1,
          last_active_date: '2026-12-22',
          notification_prefs: { habits: true },
        },
      ],
      habits: [
        { id: 'h-1', user_id: 'u-habit-due', name: 'Read 20 pages', target_count: 1 },
        { id: 'h-2', user_id: 'u-habit-due', name: 'Hydrate', target_count: 2 },
        { id: 'h-3', user_id: 'u-habit-opted-out', name: 'Stretch', target_count: 1 },
        { id: 'h-4', user_id: 'u-habit-deduped', name: 'Journal', target_count: 1 },
      ],
      habit_logs: [
        // Hydrate is already completed (2 / 2), leaving only "Read 20 pages" incomplete.
        { user_id: 'u-habit-due', habit_id: 'h-2', log_date: '2026-12-23', count: 2 },
      ],
      notifications: [
        { user_id: 'u-streak-deduped', kind: 'streak', action_url: '/app/focus' },
        { user_id: 'u-habit-deduped', kind: 'habit', action_url: '/app/habits' },
      ],
    }

    const handler = createRemindersHandler({
      createClient: () => makeMockClient(tables, inserted),
      getEnv: envOf({
        CRON_SECRET: 'cron-ok',
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'service-key',
      }),
      now: () => now,
    })

    const res = await handler(
      new Request('https://example.test/send-reminders', {
        method: 'POST',
        headers: { 'x-cron-secret': 'cron-ok' },
      }),
    )

    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
    expect(await res.json()).toEqual({ ok: true, created: 2 })

    expect(inserted).toHaveLength(2)
    expect(inserted).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          user_id: 'u-streak-due',
          kind: 'streak',
          action_url: '/app/focus',
          title: 'Keep your 7-day streak alive',
        }),
        expect.objectContaining({
          user_id: 'u-habit-due',
          kind: 'habit',
          action_url: '/app/habits',
          title: 'Habit check-in: Read 20 pages',
        }),
      ]),
    )
  })
})
