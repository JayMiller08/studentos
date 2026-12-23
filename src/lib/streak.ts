import { differenceInCalendarDays, parseISO, startOfDay } from 'date-fns'
import { toDateKey } from '@/lib/utils'

/** A streak freeze is earned for every this many days in a row. */
export const STREAK_FREEZE_EVERY_DAYS = 7

/** The most streak freezes a user can hold at once. */
export const MAX_STREAK_FREEZES = 2

/** Freezes a new user starts with. */
export const STARTING_STREAK_FREEZES = 1

/** The profile fields the streak rules read. */
export interface StreakProfile {
  current_streak: number
  longest_streak: number
  last_active_date: string | null
  streak_freezes?: number
  timezone?: string | null
}

type StreakReadable = Pick<
  StreakProfile,
  'current_streak' | 'last_active_date' | 'streak_freezes' | 'timezone'
>

/** Formats `now` as `yyyy-MM-dd` in the user's profile timezone (falls back to device local). */
export function dateKeyInTimezone(now: Date, timeZone?: string | null): string {
  if (!timeZone) return toDateKey(now)
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now)
  } catch {
    return toDateKey(now)
  }
}

export function heldFreezes(profile: Pick<StreakProfile, 'streak_freezes'>): number | null {
  const value = profile.streak_freezes
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return Math.min(MAX_STREAK_FREEZES, Math.max(0, Math.floor(value)))
}

/** Whole calendar days from last_active_date to `now` in the profile's timezone. */
function daysSinceActive(
  profile: Pick<StreakProfile, 'last_active_date' | 'timezone'>,
  now: Date,
): number | null {
  if (!profile.last_active_date) return null
  const lastActive = parseISO(profile.last_active_date)
  if (Number.isNaN(lastActive.getTime())) return null
  const today = parseISO(dateKeyInTimezone(now, profile.timezone))
  return differenceInCalendarDays(startOfDay(today), startOfDay(lastActive))
}

export function isStreakProtected(
  profile: StreakReadable | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!profile || profile.current_streak <= 0) return false
  return daysSinceActive(profile, now) === 2 && (heldFreezes(profile) ?? 0) > 0
}

export function effectiveStreak(
  profile: StreakReadable | null | undefined,
  now: Date = new Date(),
): number {
  if (!profile || profile.current_streak <= 0) return 0
  const daysSince = daysSinceActive(profile, now)
  if (daysSince === null) return 0
  if (daysSince <= 1) return profile.current_streak
  return isStreakProtected(profile, now) ? profile.current_streak : 0
}

export interface StreakAdvance {
  patch: {
    current_streak: number
    longest_streak: number
    last_active_date: string
    streak_freezes?: number
  }
  usedFreeze: boolean
  earnedFreeze: boolean
}

export function advanceStreak(profile: StreakProfile, now: Date = new Date()): StreakAdvance | null {
  const daysSince = daysSinceActive(profile, now)
  if (daysSince !== null && daysSince <= 0) return null

  const current = Math.max(0, profile.current_streak)
  const freezes = heldFreezes(profile)

  let next = 1
  let usedFreeze = false
  if (daysSince === 1) {
    next = current + 1
  } else if (daysSince === 2 && current > 0 && freezes !== null && freezes > 0) {
    next = current + 1
    usedFreeze = true
  }

  let nextFreezes = freezes
  let earnedFreeze = false
  if (nextFreezes !== null) {
    if (usedFreeze) nextFreezes -= 1
    if (next % STREAK_FREEZE_EVERY_DAYS === 0 && nextFreezes < MAX_STREAK_FREEZES) {
      nextFreezes += 1
      earnedFreeze = true
    }
  }

  return {
    patch: {
      current_streak: next,
      longest_streak: Math.max(profile.longest_streak, next),
      last_active_date: dateKeyInTimezone(now, profile.timezone),
      ...(nextFreezes === null ? {} : { streak_freezes: nextFreezes }),
    },
    usedFreeze,
    earnedFreeze,
  }
}
