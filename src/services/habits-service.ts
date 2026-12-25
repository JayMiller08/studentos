import {
  addDays,
  differenceInCalendarDays,
  parseISO,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
  subWeeks,
} from 'date-fns'
import { toDateKey } from '@/lib/utils'
import { byUser, isUniqueViolation, table } from '@/services/db'
import type { Habit, HabitCadence, HabitLog } from '@/types/models'

const habits = () => table<Habit>('habits')
const habitLogs = () => table<HabitLog>('habit_logs')

export interface HabitInput {
  name: string
  emoji?: string
  color?: string
  cadence?: HabitCadence
  target_count?: number
  reminder_time?: string | null
}

export interface LogIncrementResult {
  count: number
  /** True only when this action crossed the threshold from incomplete to complete. */
  completedNow: boolean
}

export const habitsService = {
  async list(userId: string): Promise<Habit[]> {
    return habits().list({
      filters: byUser(userId, [{ column: 'archived', op: 'eq', value: false }]),
      orderBy: { column: 'sort_order', ascending: true },
    })
  },

  async create(userId: string, input: HabitInput): Promise<Habit> {
    return habits().insert({
      user_id: userId,
      name: input.name,
      emoji: input.emoji ?? '✅',
      color: input.color ?? '#2563eb',
      cadence: input.cadence ?? 'daily',
      target_count: input.target_count ?? 1,
      reminder_time: input.reminder_time ?? null,
      archived: false,
      sort_order: 0,
    })
  },

  async update(id: string, patch: Partial<HabitInput> & { archived?: boolean }): Promise<Habit> {
    return habits().update(id, patch)
  },

  async remove(id: string): Promise<void> {
    return habits().remove(id)
  },

  async listLogs(userId: string, fromKey: string, toKey: string): Promise<HabitLog[]> {
    return habitLogs().list({
      filters: byUser(userId, [
        { column: 'log_date', op: 'gte', value: fromKey },
        { column: 'log_date', op: 'lte', value: toKey },
      ]),
    })
  },

  /** Toggle a single-count habit completion for a day. Returns true when now completed. */
  async toggleLog(userId: string, habitId: string, dateKey: string): Promise<boolean> {
    const existing = await habitLogs().list({
      filters: byUser(userId, [
        { column: 'habit_id', op: 'eq', value: habitId },
        { column: 'log_date', op: 'eq', value: dateKey },
      ]),
      limit: 1,
    })
    const first = existing[0]
    if (first) {
      await habitLogs().remove(first.id)
      return false
    }
    try {
      await habitLogs().insert({ user_id: userId, habit_id: habitId, log_date: dateKey, count: 1 })
    } catch (error) {
      if (!isUniqueViolation(error)) throw error
    }
    return true
  },

  /**
   * Increment a habit log for `dateKey` against `targetCount`:
   * - Single-count (`targetCount <= 1`): toggles `0 ↔ 1`.
   * - Multi-count (`targetCount > 1`): increments `0 → 1 → ... → targetCount`,
   *   then tapping once more resets back to `0` (so accidental taps are reversible).
   */
  async incrementLog(
    userId: string,
    habitId: string,
    dateKey: string,
    targetCount: number,
  ): Promise<LogIncrementResult> {
    const target = Math.max(1, targetCount)
    if (target === 1) {
      const done = await habitsService.toggleLog(userId, habitId, dateKey)
      return { count: done ? 1 : 0, completedNow: done }
    }

    const existing = await habitLogs().list({
      filters: byUser(userId, [
        { column: 'habit_id', op: 'eq', value: habitId },
        { column: 'log_date', op: 'eq', value: dateKey },
      ]),
      limit: 1,
    })
    const row = existing[0]
    if (!row) {
      try {
        await habitLogs().insert({ user_id: userId, habit_id: habitId, log_date: dateKey, count: 1 })
        return { count: 1, completedNow: 1 >= target }
      } catch (error) {
        if (!isUniqueViolation(error)) throw error
        return { count: 1, completedNow: false }
      }
    }

    if (row.count >= target) {
      await habitLogs().remove(row.id)
      return { count: 0, completedNow: false }
    }

    const nextCount = row.count + 1
    await habitLogs().update(row.id, { count: nextCount })
    return { count: nextCount, completedNow: row.count < target && nextCount >= target }
  },
}

// ── Pure stats helpers ─────────────────────────────────────────────────────

/** Consecutive-day streak for a daily habit (today may still be pending). */
export function dailyStreak(logDates: Set<string>, now = new Date()): number {
  let cursor = now
  if (!logDates.has(toDateKey(cursor))) cursor = subDays(cursor, 1)
  let streak = 0
  while (logDates.has(toDateKey(cursor))) {
    streak += 1
    cursor = subDays(cursor, 1)
  }
  return streak
}

/** Streak measured in the habit's native cadence (days, weeks, or months). */
export function habitStreak(habit: Habit, logs: HabitLog[], now = new Date()): number {
  const mine = logs.filter((log) => log.habit_id === habit.id)
  if (habit.cadence === 'daily') {
    const completedDays = new Set(
      mine.filter((log) => log.count >= habit.target_count).map((log) => log.log_date),
    )
    return dailyStreak(completedDays, now)
  }

  if (habit.cadence === 'weekly') {
    const byWeek = new Map<string, number>()
    for (const log of mine) {
      const wk = toDateKey(startOfWeek(parseISO(log.log_date), { weekStartsOn: 1 }))
      byWeek.set(wk, (byWeek.get(wk) ?? 0) + log.count)
    }
    let cursor = startOfWeek(now, { weekStartsOn: 1 })
    if ((byWeek.get(toDateKey(cursor)) ?? 0) < habit.target_count) cursor = subWeeks(cursor, 1)
    let streak = 0
    while ((byWeek.get(toDateKey(cursor)) ?? 0) >= habit.target_count) {
      streak += 1
      cursor = subWeeks(cursor, 1)
    }
    return streak
  }

  const byMonth = new Map<string, number>()
  for (const log of mine) {
    const mo = log.log_date.slice(0, 7)
    byMonth.set(mo, (byMonth.get(mo) ?? 0) + log.count)
  }
  let cursor = startOfMonth(now)
  if ((byMonth.get(toDateKey(cursor).slice(0, 7)) ?? 0) < habit.target_count) {
    cursor = subMonths(cursor, 1)
  }
  let streak = 0
  while ((byMonth.get(toDateKey(cursor).slice(0, 7)) ?? 0) >= habit.target_count) {
    streak += 1
    cursor = subMonths(cursor, 1)
  }
  return streak
}

/** Completion rate over the trailing `days` window (daily habits). */
export function completionRate(
  logDates: Set<string>,
  habitCreatedAt: string,
  days: number,
  now = new Date(),
): number {
  const habitAgeDays = differenceInCalendarDays(now, parseISO(habitCreatedAt)) + 1
  const window = Math.max(1, Math.min(days, habitAgeDays))
  let hits = 0
  for (let i = 0; i < window; i += 1) {
    if (logDates.has(toDateKey(subDays(now, i)))) hits += 1
  }
  return Math.round((hits / window) * 100)
}

/** True when the habit met its target within the current cadence period around `now`. */
export function completedThisPeriod(
  habit: Habit,
  logs: HabitLog[],
  now = new Date(),
): { count: number; done: boolean } {
  const today = toDateKey(now)
  let relevant: HabitLog[]
  if (habit.cadence === 'daily') {
    relevant = logs.filter((log) => log.habit_id === habit.id && log.log_date === today)
  } else if (habit.cadence === 'weekly') {
    const start = startOfWeek(now, { weekStartsOn: 1 })
    const weekStart = toDateKey(start)
    const weekEnd = toDateKey(addDays(start, 6))
    relevant = logs.filter(
      (log) => log.habit_id === habit.id && log.log_date >= weekStart && log.log_date <= weekEnd,
    )
  } else {
    const monthPrefix = today.slice(0, 7)
    relevant = logs.filter(
      (log) => log.habit_id === habit.id && log.log_date.startsWith(monthPrefix),
    )
  }
  const count = relevant.reduce((sum, log) => sum + log.count, 0)
  return { count, done: count >= habit.target_count }
}
