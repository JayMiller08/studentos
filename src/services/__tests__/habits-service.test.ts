// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  completedThisPeriod,
  completionRate,
  dailyStreak,
  habitsService,
  habitStreak,
} from '@/services/habits-service'
import type { Habit, HabitLog } from '@/types/models'

const NOW = new Date('2026-07-23T20:00:00')

const makeHabit = (overrides: Partial<Habit> = {}): Habit => ({
  id: 'h1',
  user_id: 'u1',
  name: 'Water',
  emoji: '💧',
  color: '#0891b2',
  cadence: 'daily',
  target_count: 1,
  reminder_time: null,
  archived: false,
  sort_order: 0,
  created_at: '2026-07-01T00:00:00Z',
  updated_at: '2026-07-01T00:00:00Z',
  ...overrides,
})

const makeLog = (log_date: string, count = 1, habit_id = 'h1'): HabitLog => ({
  id: `l-${habit_id}-${log_date}`,
  user_id: 'u1',
  habit_id,
  log_date,
  count,
  created_at: `${log_date}T09:00:00Z`,
  updated_at: `${log_date}T09:00:00Z`,
})

beforeEach(() => {
  localStorage.clear()
})

describe('dailyStreak', () => {
  it('counts consecutive days ending today', () => {
    const dates = new Set(['2026-07-23', '2026-07-22', '2026-07-21'])
    expect(dailyStreak(dates, NOW)).toBe(3)
  })

  it('allows today to be pending (streak from yesterday)', () => {
    const dates = new Set(['2026-07-22', '2026-07-21'])
    expect(dailyStreak(dates, NOW)).toBe(2)
  })

  it('is zero when the last log is 2+ days old', () => {
    const dates = new Set(['2026-07-20', '2026-07-19'])
    expect(dailyStreak(dates, NOW)).toBe(0)
  })
})

describe('completionRate', () => {
  it('computes rate over the window, capped by habit age', () => {
    const dates = new Set(['2026-07-23', '2026-07-22', '2026-07-20'])
    expect(completionRate(dates, '2026-07-19T00:00:00', 30, NOW)).toBe(60)
  })

  it('returns 100 when every day in a short window is hit', () => {
    const dates = new Set(['2026-07-23', '2026-07-22'])
    expect(completionRate(dates, '2026-07-22T00:00:00', 30, NOW)).toBe(100)
  })
})

describe('completedThisPeriod respects supplied `now`', () => {
  it('evaluates daily and monthly habits against `now`, not system clock', () => {
    const daily = makeHabit({ cadence: 'daily', target_count: 2 })
    const logs = [makeLog('2026-07-23', 2)]
    expect(completedThisPeriod(daily, logs, NOW)).toEqual({ count: 2, done: true })

    const monthly = makeHabit({ cadence: 'monthly', target_count: 5 })
    const mLogs = [makeLog('2026-07-05', 3), makeLog('2026-07-19', 2), makeLog('2026-06-28', 4)]
    expect(completedThisPeriod(monthly, mLogs, NOW)).toEqual({ count: 5, done: true })
  })

  it('bounds weekly habits to the Monday–Sunday week containing `now`', () => {
    const weekly = makeHabit({ cadence: 'weekly', target_count: 3 })
    const logs = [
      makeLog('2026-07-19', 2), // previous Sunday (excluded)
      makeLog('2026-07-20', 1), // Monday of NOW's week
      makeLog('2026-07-22', 1), // Wednesday
      makeLog('2026-07-27', 3), // next Monday (excluded)
    ]
    expect(completedThisPeriod(weekly, logs, NOW)).toEqual({ count: 2, done: false })
  })
})

describe('habitStreak for weekly/monthly cadences', () => {
  it('counts consecutive weeks hitting target_count', () => {
    const weekly = makeHabit({ cadence: 'weekly', target_count: 2 })
    const logs = [
      makeLog('2026-07-21', 2), // this week
      makeLog('2026-07-14', 2), // last week
      makeLog('2026-07-07', 1), // missed week
    ]
    expect(habitStreak(weekly, logs, NOW)).toBe(2)
  })
})

describe('incrementLog for multi-count habits', () => {
  it('steps 1 -> 2 -> 3 (completedNow only at 3) then resets on next tap', async () => {
    expect(await habitsService.incrementLog('u1', 'h1', '2026-07-23', 3)).toEqual({ count: 1, completedNow: false })
    expect(await habitsService.incrementLog('u1', 'h1', '2026-07-23', 3)).toEqual({ count: 2, completedNow: false })
    expect(await habitsService.incrementLog('u1', 'h1', '2026-07-23', 3)).toEqual({ count: 3, completedNow: true })
    expect(await habitsService.incrementLog('u1', 'h1', '2026-07-23', 3)).toEqual({ count: 0, completedNow: false })
  })
})
