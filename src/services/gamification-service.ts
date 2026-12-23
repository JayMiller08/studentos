import { startOfDay } from 'date-fns'
import { advanceStreak, effectiveStreak, STARTING_STREAK_FREEZES, type StreakAdvance } from '@/lib/streak'
import { supabase } from '@/lib/supabase'
import { byUser, rpc, table } from '@/services/db'
import type {
  Achievement,
  BadgeDef,
  HabitLog,
  PomodoroSession,
  Profile,
  StudySession,
  XpLedgerEntry,
} from '@/types/models'

/**
 * Gamification: XP, levels, streaks and achievements.
 *
 * Level curve: level n starts at 100 · (n−1)² XP — early levels come fast,
 * later ones reward consistency (L2 @ 100, L3 @ 400, L5 @ 1600, L10 @ 8100).
 *
 * Since migration 00016 the client never writes XP, a level, a streak or a
 * badge. It reports what happened — "this focus block is done" or "this habit
 * reached its target" — and the database decides what that is worth via
 * `record_activity` and `unlock_badge`. Demo mode mirrors the same rules on
 * localStorage.
 */

export type XpEvent = 'pomodoro_completed' | 'study_session' | 'habit_completed'

export interface ActivityRule {
  /** XP per occurrence. */
  amount: number
  /** Occurrences paid per user per rolling 24h window; later ones record at 0. */
  dailyCap: number
  /** Whether it counts as active for the daily streak. */
  advancesStreak: boolean
}

/**
 * What each activity pays.
 *
 * Mirrors `public.xp_rewards` (migrations 00016 & 00021); `xp-integrity-sql.test.ts`
 * verifies parity. Both completed pomodoros, deep work / partial focus sessions,
 * and habit completions keep the daily streak alive.
 */
export const ACTIVITY_RULES: Record<XpEvent, ActivityRule> = {
  pomodoro_completed: { amount: 5, dailyCap: 12, advancesStreak: true },
  study_session: { amount: 0, dailyCap: 0, advancesStreak: true },
  habit_completed: { amount: 5, dailyCap: 10, advancesStreak: true },
}

export function levelForXp(xp: number): number {
  return Math.floor(Math.sqrt(Math.max(0, xp) / 100)) + 1
}

export function xpForLevel(level: number): number {
  return 100 * (level - 1) ** 2
}

export function levelProgress(xp: number): { level: number; current: number; needed: number; percent: number } {
  const level = levelForXp(xp)
  const floor = xpForLevel(level)
  const ceiling = xpForLevel(level + 1)
  const current = xp - floor
  const needed = ceiling - floor
  return { level, current, needed, percent: Math.round((current / needed) * 100) }
}

/** Active badge catalog — mirrors `public.badges` (retired academic badges excluded). */
export const BADGES: BadgeDef[] = [
  { id: 'first-pomodoro', name: 'Deep Diver', description: 'Complete your first Pomodoro focus session', emoji: '🍅', xp_reward: 50 },
  { id: 'focus-10h', name: 'Focus Apprentice', description: 'Log 10 hours of focused work', emoji: '⏱️', xp_reward: 150 },
  { id: 'focus-50h', name: 'Focus Master', description: 'Log 50 hours of focused work', emoji: '🧠', xp_reward: 400 },
  { id: 'streak-7', name: 'One Week Wonder', description: 'Keep a 7-day streak alive', emoji: '🔥', xp_reward: 200 },
  { id: 'streak-30', name: 'Unstoppable', description: 'Keep a 30-day streak alive', emoji: '🌋', xp_reward: 600 },
  { id: 'habit-builder', name: 'Habit Builder', description: 'Complete habits 21 times', emoji: '🌱', xp_reward: 200 },
  { id: 'level-5', name: 'Rising Star', description: 'Reach level 5', emoji: '⭐', xp_reward: 0 },
  { id: 'level-10', name: 'Legend', description: 'Reach level 10', emoji: '🏆', xp_reward: 0 },
]

/**
 * Thresholds checked by `badge_earned()` in SQL (migrations 00016 & 00021).
 * `xp-integrity-sql.test.ts` holds them equal.
 */
export const BADGE_THRESHOLDS = {
  /** Minutes focused, in total. */
  'focus-10h': 600,
  'focus-50h': 3000,
  /** Habit check-ins, in total. */
  'habit-builder': 21,
  /** Best streak, in days. */
  'streak-7': 7,
  'streak-30': 30,
  /** Level reached. */
  'level-5': 5,
  'level-10': 10,
} as const

const achievements = () => table<Achievement>('achievements')
const ledger = () => table<XpLedgerEntry>('xp_ledger')

// ── Recording progress ──────────────────────────────────────────────────────

/** What recording one activity did. */
export interface ActivityResult {
  /** XP this occurrence paid: 0 for a repeat, or once the 24h cap is reached. */
  awarded: number
  totalXp: number
  level: number
  /** What it did to the streak; null when the streak didn't move. */
  streak: StreakAdvance | null
}

/** What asking for a badge did. */
export interface BadgeUnlock {
  /** True only the first time, and only if the badge's condition holds. */
  unlocked: boolean
  awarded: number
  totalXp: number
  level: number
}

/** A row from `record_activity`, as PostgREST returns it. */
interface ActivityRow {
  awarded: number
  total_xp: number
  new_level: number
  streak: number | null
  best_streak: number | null
  freezes: number | null
  /** yyyy-MM-dd */
  active_on: string | null
  used_freeze: boolean
  earned_freeze: boolean
  streak_changed: boolean
}

function streakFromRow(row: ActivityRow): StreakAdvance | null {
  if (!row.streak_changed || row.streak === null || row.active_on === null) return null
  return {
    patch: {
      current_streak: row.streak,
      longest_streak: row.best_streak ?? row.streak,
      last_active_date: row.active_on,
      ...(row.freezes === null ? {} : { streak_freezes: row.freezes }),
    },
    usedFreeze: row.used_freeze,
    earnedFreeze: row.earned_freeze,
  }
}

/**
 * Canonical source key matching SQL `canonical_activity_source()` so demo mode
 * cannot double-pay alternate casings or extra colon segments either.
 */
function canonicalSourceId(event: XpEvent, sourceId: string): string | null {
  if (event === 'habit_completed') {
    const match = /^([^:]+):(\d{4}-\d{2}-\d{2})$/.exec(sourceId.trim())
    if (!match) return null
    return `${match[1]!.toLowerCase()}:${match[2]}`
  }
  const trimmed = sourceId.trim().toLowerCase()
  return trimmed.length > 0 && trimmed.length <= 128 ? trimmed : null
}

/** `award_xp`'s twin, for demo mode. */
export async function awardXpLocally(
  userId: string,
  event: string,
  sourceId: string,
  amount: number,
): Promise<{ awarded: number; totalXp: number; level: number }> {
  const profiles = table<Profile>('profiles')
  const profile = await profiles.get(userId)
  if (!profile) return { awarded: 0, totalXp: 0, level: 1 }

  const seen = await ledger().count(
    byUser(userId, [
      { column: 'event', op: 'eq', value: event },
      { column: 'source_id', op: 'eq', value: sourceId },
    ]),
  )
  if (seen > 0) return { awarded: 0, totalXp: profile.xp, level: profile.level }

  const paid = Math.max(0, Math.round(amount))
  await ledger().insert({ user_id: userId, event, source_id: sourceId, amount: paid })
  if (paid === 0) return { awarded: 0, totalXp: profile.xp, level: profile.level }

  const totalXp = profile.xp + paid
  const level = levelForXp(totalXp)
  await profiles.update(userId, { xp: totalXp, level })
  return { awarded: paid, totalXp, level }
}

/** `touch_streak`'s twin, for demo mode. */
export async function touchStreakLocally(userId: string): Promise<StreakAdvance | null> {
  const profiles = table<Profile>('profiles')
  const profile = await profiles.get(userId)
  if (!profile) return null
  const advance = advanceStreak({
    ...profile,
    streak_freezes: profile.streak_freezes ?? STARTING_STREAK_FREEZES,
  })
  if (advance) await profiles.update(userId, advance.patch)
  return advance
}

/** `activity_happened`'s twin for demo mode. */
async function happenedLocally(userId: string, event: XpEvent, sourceId: string): Promise<boolean> {
  const own = <Row extends { user_id: string }>(row: Row | null): row is Row =>
    row !== null && row.user_id === userId
  switch (event) {
    case 'study_session': {
      const session = await table<StudySession>('study_sessions').get(sourceId)
      return own(session) && session.minutes > 0
    }
    case 'pomodoro_completed': {
      const rows = await table<PomodoroSession>('pomodoro_sessions').list({
        filters: byUser(userId, [{ column: 'study_session_id', op: 'eq', value: sourceId }]),
      })
      return rows.some((row) => row.kind === 'focus' && row.completed)
    }
    case 'habit_completed': {
      const [habitId, logDate] = sourceId.split(':')
      if (!habitId || !logDate) return false
      const logged = await table<HabitLog>('habit_logs').count(
        byUser(userId, [
          { column: 'habit_id', op: 'eq', value: habitId },
          { column: 'log_date', op: 'eq', value: logDate },
        ]),
      )
      return logged > 0
    }
  }
}

/** `record_activity`'s twin, for demo mode. */
async function recordActivityLocally(userId: string, event: XpEvent, sourceId: string): Promise<ActivityResult> {
  const canonical = canonicalSourceId(event, sourceId)
  if (!canonical || !(await happenedLocally(userId, event, canonical))) {
    throw new Error('There is nothing to record for that.')
  }
  const rule = ACTIVITY_RULES[event]
  const windowStart = Math.min(startOfDay(new Date()).getTime(), Date.now() - 24 * 60 * 60 * 1000)
  const paidToday = (
    await ledger().list({
      filters: byUser(userId, [
        { column: 'event', op: 'eq', value: event },
        { column: 'created_at', op: 'gte', value: new Date(windowStart).toISOString() },
      ]),
    })
  ).filter((row) => row.amount > 0).length

  const award = await awardXpLocally(userId, event, canonical, paidToday >= rule.dailyCap ? 0 : rule.amount)
  const streak = rule.advancesStreak ? await touchStreakLocally(userId) : null
  return { awarded: award.awarded, totalXp: award.totalXp, level: award.level, streak }
}

/** `unlock_badge`'s twin, for demo mode. */
async function unlockBadgeLocally(userId: string, badgeId: string): Promise<BadgeUnlock> {
  const badge = BADGES.find((def) => def.id === badgeId)
  if (!badge) throw new Error(`Unknown badge "${badgeId}".`)
  const held = await achievements().count(byUser(userId, [{ column: 'badge_id', op: 'eq', value: badgeId }]))
  if (held === 0) {
    await achievements().insert({ user_id: userId, badge_id: badgeId, unlocked_at: new Date().toISOString() })
  }
  const award = await awardXpLocally(userId, 'badge_unlocked', badgeId, held === 0 ? badge.xp_reward : 0)
  return { unlocked: held === 0, ...award }
}

// ── Service ─────────────────────────────────────────────────────────────────

export interface AwardResult {
  /** XP actually paid: the activity, plus any badge rewards it unlocked. */
  xpGained: number
  leveledUpTo: number | null
  unlockedBadges: BadgeDef[]
  /** What the activity did to the streak, or null if it didn't move. */
  streak: StreakAdvance | null
  /** Latest server-confirmed totals so callers can update refs without stale reads. */
  totalXp: number
  level: number
}

export const gamificationService = {
  listAchievements(userId: string): Promise<Achievement[]> {
    return achievements().list({ filters: byUser(userId) })
  },

  /**
   * Report an activity, identified by the row it happened to: the study
   * session id, or `<habit id>:<yyyy-MM-dd>` for a habit check-in.
   */
  async recordActivity(userId: string, event: XpEvent, sourceId: string): Promise<ActivityResult> {
    if (!supabase) return recordActivityLocally(userId, event, sourceId)
    const [row] = await rpc<ActivityRow>('record_activity', { p_event: event, p_source_id: sourceId })
    if (!row) throw new Error('record_activity returned nothing')
    return { awarded: row.awarded, totalXp: row.total_xp, level: row.new_level, streak: streakFromRow(row) }
  },

  /** Ask for a badge. The database checks the condition again before it pays. */
  async unlockBadge(userId: string, badgeId: string): Promise<BadgeUnlock> {
    if (!supabase) return unlockBadgeLocally(userId, badgeId)
    const [row] = await rpc<{ unlocked: boolean; awarded: number; total_xp: number; new_level: number }>(
      'unlock_badge',
      { p_badge_id: badgeId },
    )
    if (!row) throw new Error('unlock_badge returned nothing')
    return { unlocked: row.unlocked, awarded: row.awarded, totalXp: row.total_xp, level: row.new_level }
  },

  /**
   * Record an activity, then try any badges it might have unlocked.
   * Both `pomodoro_completed` and `study_session` (deep work / partial focus)
   * advance total focus minute badges (`focus-10h`, `focus-50h`).
   */
  async award(userId: string, profile: Profile, event: XpEvent, sourceId: string): Promise<AwardResult> {
    const activity = await gamificationService.recordActivity(userId, event, sourceId)
    const result: AwardResult = {
      xpGained: activity.awarded,
      leveledUpTo: null,
      unlockedBadges: [],
      streak: activity.streak,
      totalXp: activity.totalXp,
      level: activity.level,
    }
    let level = activity.level
    let totalXp = activity.totalXp

    const held = new Set((await gamificationService.listAchievements(userId)).map((a) => a.badge_id))
    const countOf = (tableName: string) => table<{ id: string }>(tableName).count(byUser(userId))
    const checks: Array<{ id: string; passes: () => Promise<boolean> }> = []

    if (event === 'pomodoro_completed') {
      checks.push({ id: 'first-pomodoro', passes: async () => true })
    }
    if (event === 'pomodoro_completed' || event === 'study_session') {
      let focusMinutes: Promise<number> | null = null
      const totalFocusMinutes = () => {
        focusMinutes ??= table<StudySession>('study_sessions')
          .list({ filters: byUser(userId) })
          .then((sessions) => sessions.reduce((sum, session) => sum + session.minutes, 0))
        return focusMinutes
      }
      checks.push({ id: 'focus-10h', passes: async () => (await totalFocusMinutes()) >= BADGE_THRESHOLDS['focus-10h'] })
      checks.push({ id: 'focus-50h', passes: async () => (await totalFocusMinutes()) >= BADGE_THRESHOLDS['focus-50h'] })
    }
    if (event === 'habit_completed') {
      checks.push({
        id: 'habit-builder',
        passes: async () => (await countOf('habit_logs')) >= BADGE_THRESHOLDS['habit-builder'],
      })
    }

    const best = activity.streak
      ? activity.streak.patch.longest_streak
      : Math.max(profile.longest_streak, effectiveStreak(profile))
    if (best >= BADGE_THRESHOLDS['streak-7']) checks.push({ id: 'streak-7', passes: async () => true })
    if (best >= BADGE_THRESHOLDS['streak-30']) checks.push({ id: 'streak-30', passes: async () => true })

    const tryUnlock = async (badgeId: string) => {
      if (held.has(badgeId)) return
      held.add(badgeId)
      const unlock = await gamificationService.unlockBadge(userId, badgeId)
      level = unlock.level
      totalXp = unlock.totalXp
      if (!unlock.unlocked) return
      const def = BADGES.find((badge) => badge.id === badgeId)
      if (def) result.unlockedBadges.push(def)
      result.xpGained += unlock.awarded
    }

    for (const check of checks) {
      if (!held.has(check.id) && (await check.passes())) await tryUnlock(check.id)
    }
    if (level >= BADGE_THRESHOLDS['level-5']) await tryUnlock('level-5')
    if (level >= BADGE_THRESHOLDS['level-10']) await tryUnlock('level-10')

    result.totalXp = totalXp
    result.level = level
    if (level > profile.level) result.leveledUpTo = level
    return result
  },
}
