import { getDay, parseISO, startOfDay } from 'date-fns'
import { advanceStreak, effectiveStreak, STARTING_STREAK_FREEZES, type StreakAdvance } from '@/lib/streak'
import { supabase } from '@/lib/supabase'
import { toDateKey } from '@/lib/utils'
import { byUser, rpc, table } from '@/services/db'
import type {
  Achievement,
  BadgeDef,
  Habit,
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

/** Active badge catalog — mirrors `public.badges` (8 visible + 16 hidden). */
export const BADGES: BadgeDef[] = [
  // Standard visible milestones
  { id: 'first-pomodoro', name: 'Deep Diver', description: 'Complete your first Pomodoro focus session', emoji: '🍅', xp_reward: 50, hidden: false, category: 'focus' },
  { id: 'focus-10h', name: 'Focus Apprentice', description: 'Log 10 hours of focused work', emoji: '⏱️', xp_reward: 150, hidden: false, category: 'focus' },
  { id: 'focus-50h', name: 'Focus Master', description: 'Log 50 hours of focused work', emoji: '🧠', xp_reward: 400, hidden: false, category: 'focus' },
  { id: 'streak-7', name: 'One Week Wonder', description: 'Keep a 7-day streak alive', emoji: '🔥', xp_reward: 200, hidden: false, category: 'streak' },
  { id: 'streak-30', name: 'Unstoppable', description: 'Keep a 30-day streak alive', emoji: '🌋', xp_reward: 600, hidden: false, category: 'streak' },
  { id: 'habit-builder', name: 'Habit Builder', description: 'Complete habits 21 times', emoji: '🌱', xp_reward: 200, hidden: false, category: 'habits' },
  { id: 'level-5', name: 'Rising Star', description: 'Reach level 5', emoji: '⭐', xp_reward: 0, hidden: false, category: 'streak' },
  { id: 'level-10', name: 'Legend', description: 'Reach level 10', emoji: '🏆', xp_reward: 0, hidden: false, category: 'streak' },
  // Hidden secret achievements
  { id: 'night-owl', name: 'Midnight Scholar', description: 'Complete a 15+ min focus session between 11 PM and 5 AM', emoji: '🦉', xp_reward: 75, hidden: true, category: 'focus' },
  { id: 'early-riser', name: 'Dawn Patrol', description: 'Complete a 15+ min focus session between 5 AM and 8 AM', emoji: '🌅', xp_reward: 75, hidden: true, category: 'focus' },
  { id: 'deep-work-marathon', name: 'Flow State', description: 'Complete a single 90+ minute Deep Work session', emoji: '🏔️', xp_reward: 150, hidden: true, category: 'focus' },
  { id: 'zero-distractions', name: 'Laser Locked', description: 'Complete 5 focus sessions (25+ min) with zero distractions', emoji: '🧘', xp_reward: 100, hidden: true, category: 'focus' },
  { id: 'pomodoro-hat-trick', name: 'Hat Trick', description: 'Finish 3 completed Pomodoro focus sessions in a single day', emoji: '🎩', xp_reward: 100, hidden: true, category: 'focus' },
  { id: 'focus-100h', name: 'Centurion', description: 'Log 100 hours of focused work', emoji: '👑', xp_reward: 750, hidden: true, category: 'focus' },
  { id: 'habit-architect', name: 'Routine Architect', description: 'Maintain 5 or more active habits at once', emoji: '🏗️', xp_reward: 75, hidden: true, category: 'habits' },
  { id: 'habit-century', name: 'Century Club', description: 'Log 100 total habit check-ins', emoji: '💯', xp_reward: 350, hidden: true, category: 'habits' },
  { id: 'full-sweep', name: 'Clean Sweep', description: 'Complete 4 or more distinct habits in a single day', emoji: '✨', xp_reward: 100, hidden: true, category: 'habits' },
  { id: 'weekend-warrior', name: 'Weekend Warrior', description: 'Stay active on 4 or more weekend days', emoji: '🛡️', xp_reward: 125, hidden: true, category: 'habits' },
  { id: 'streak-14', name: 'Fortnight Force', description: 'Keep a 14-day streak alive', emoji: '⚡', xp_reward: 250, hidden: true, category: 'streak' },
  { id: 'streak-100', name: 'Diamond Discipline', description: 'Keep a 100-day streak alive', emoji: '💎', xp_reward: 1000, hidden: true, category: 'streak' },
  { id: 'level-15', name: 'Ascended', description: 'Reach level 15', emoji: '🌌', xp_reward: 0, hidden: true, category: 'streak' },
  { id: 'squad-founder', name: 'Team Player', description: 'Start or join an accountability squad', emoji: '🤝', xp_reward: 75, hidden: true, category: 'social' },
  { id: 'cheerleader', name: 'Hype Squad', description: 'Send 3 or more squad nudges or profile kudos to friends', emoji: '📣', xp_reward: 75, hidden: true, category: 'social' },
  { id: 'crowd-favorite', name: 'Crowd Favorite', description: 'Receive 5 or more kudos reactions on your profile', emoji: '🌟', xp_reward: 100, hidden: true, category: 'social' },
]

/**
 * Thresholds checked by `badge_earned()` in SQL (migration 00025).
 * `xp-integrity-sql.test.ts` holds them equal.
 */
export const BADGE_THRESHOLDS = {
  /** Minutes focused, in total. */
  'focus-10h': 600,
  'focus-50h': 3000,
  'focus-100h': 6000,
  /** Focus session secret milestones. */
  'deep-work-marathon': 90,
  'zero-distractions': 5,
  'pomodoro-hat-trick': 3,
  /** Habit milestones. */
  'habit-builder': 21,
  'habit-architect': 5,
  'habit-century': 100,
  'full-sweep': 4,
  'weekend-warrior': 4,
  /** Best streak, in days. */
  'streak-7': 7,
  'streak-14': 14,
  'streak-30': 30,
  'streak-100': 100,
  /** Level reached. */
  'level-5': 5,
  'level-10': 10,
  'level-15': 15,
  /** Social milestones. */
  cheerleader: 3,
  'crowd-favorite': 5,
} as const

const SOCIAL_BADGE_IDS = ['squad-founder', 'cheerleader', 'crowd-favorite'] as const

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

// ── Badge evaluation helper ─────────────────────────────────────────────────

export type BadgeScope = 'focus' | 'habits' | 'streak' | 'social'

function sessionHour(startedAt: string): number {
  const date = new Date(startedAt)
  return Number.isNaN(date.getTime()) ? -1 : date.getHours()
}

function isWeekendKey(dateKey: string): boolean {
  try {
    const day = getDay(parseISO(dateKey))
    return day === 0 || day === 6
  } catch {
    return false
  }
}

export interface BadgeCheckResult {
  unlockedBadges: BadgeDef[]
  xpGained: number
  totalXp: number
  level: number
}

async function evaluateBadges(
  userId: string,
  profile: Profile,
  initial: { totalXp: number; level: number; bestStreak: number },
  scopes: ReadonlySet<BadgeScope>,
): Promise<BadgeCheckResult> {
  const held = new Set((await gamificationService.listAchievements(userId)).map((a) => a.badge_id))
  let totalXp = initial.totalXp
  let level = initial.level
  let xpGained = 0
  const unlockedBadges: BadgeDef[] = []

  const tryUnlock = async (badgeId: string) => {
    if (held.has(badgeId)) return
    held.add(badgeId)
    const unlock = await gamificationService.unlockBadge(userId, badgeId)
    level = unlock.level
    totalXp = unlock.totalXp
    if (!unlock.unlocked) return
    const def = BADGES.find((badge) => badge.id === badgeId)
    if (def) unlockedBadges.push(def)
    xpGained += unlock.awarded
  }

  let cachedSessions: Promise<StudySession[]> | null = null
  let cachedPomodoros: Promise<PomodoroSession[]> | null = null
  let cachedHabits: Promise<Habit[]> | null = null
  let cachedLogs: Promise<HabitLog[]> | null = null

  const getSessions = () => {
    cachedSessions ??= table<StudySession>('study_sessions').list({ filters: byUser(userId) })
    return cachedSessions
  }
  const getPomodoros = () => {
    cachedPomodoros ??= table<PomodoroSession>('pomodoro_sessions').list({ filters: byUser(userId) })
    return cachedPomodoros
  }
  const getHabits = () => {
    cachedHabits ??= table<Habit>('habits').list({ filters: byUser(userId) })
    return cachedHabits
  }
  const getLogs = () => {
    cachedLogs ??= table<HabitLog>('habit_logs').list({ filters: byUser(userId) })
    return cachedLogs
  }

  const checks: Array<{ id: string; passes: () => Promise<boolean> }> = []

  if (scopes.has('focus')) {
    const focusMins = async () => (await getSessions()).reduce((sum, s) => sum + s.minutes, 0)
    checks.push(
      {
        id: 'first-pomodoro',
        passes: async () => (await getPomodoros()).some((p) => p.kind === 'focus' && p.completed),
      },
      { id: 'focus-10h', passes: async () => (await focusMins()) >= BADGE_THRESHOLDS['focus-10h'] },
      { id: 'focus-50h', passes: async () => (await focusMins()) >= BADGE_THRESHOLDS['focus-50h'] },
      { id: 'focus-100h', passes: async () => (await focusMins()) >= BADGE_THRESHOLDS['focus-100h'] },
      {
        id: 'night-owl',
        passes: async () =>
          (await getSessions()).some((s) => {
            if (s.minutes < 15) return false
            const h = sessionHour(s.started_at)
            return h >= 23 || (h >= 0 && h < 5)
          }),
      },
      {
        id: 'early-riser',
        passes: async () =>
          (await getSessions()).some((s) => {
            if (s.minutes < 15) return false
            const h = sessionHour(s.started_at)
            return h >= 5 && h < 8
          }),
      },
      {
        id: 'deep-work-marathon',
        passes: async () =>
          (await getSessions()).some(
            (s) => s.source === 'deep_work' && s.minutes >= BADGE_THRESHOLDS['deep-work-marathon'],
          ),
      },
      {
        id: 'zero-distractions',
        passes: async () =>
          (await getSessions()).filter((s) => s.minutes >= 25 && (s.distractions ?? 0) === 0).length >=
          BADGE_THRESHOLDS['zero-distractions'],
      },
      {
        id: 'pomodoro-hat-trick',
        passes: async () => {
          const perDay = new Map<string, number>()
          for (const p of await getPomodoros()) {
            if (p.kind !== 'focus' || !p.completed || !p.started_at) continue
            const date = new Date(p.started_at)
            if (Number.isNaN(date.getTime())) continue
            const day = toDateKey(date)
            perDay.set(day, (perDay.get(day) ?? 0) + 1)
          }
          return [...perDay.values()].some((count) => count >= BADGE_THRESHOLDS['pomodoro-hat-trick'])
        },
      },
    )
  }

  if (scopes.has('habits')) {
    checks.push(
      { id: 'habit-builder', passes: async () => (await getLogs()).length >= BADGE_THRESHOLDS['habit-builder'] },
      { id: 'habit-century', passes: async () => (await getLogs()).length >= BADGE_THRESHOLDS['habit-century'] },
      {
        id: 'habit-architect',
        passes: async () =>
          (await getHabits()).filter((h) => !h.archived).length >= BADGE_THRESHOLDS['habit-architect'],
      },
      {
        id: 'full-sweep',
        passes: async () => {
          const byDay = new Map<string, Set<string>>()
          for (const log of await getLogs()) {
            const set = byDay.get(log.log_date) ?? new Set<string>()
            set.add(log.habit_id)
            byDay.set(log.log_date, set)
          }
          return [...byDay.values()].some((set) => set.size >= BADGE_THRESHOLDS['full-sweep'])
        },
      },
    )
  }

  if (scopes.has('focus') || scopes.has('habits')) {
    checks.push({
      id: 'weekend-warrior',
      passes: async () => {
        const weekendDays = new Set<string>()
        for (const s of await getSessions()) {
          if (s.minutes <= 0 || !s.started_at) continue
          const date = new Date(s.started_at)
          if (Number.isNaN(date.getTime())) continue
          const key = toDateKey(date)
          if (isWeekendKey(key)) weekendDays.add(key)
        }
        for (const l of await getLogs()) {
          if (isWeekendKey(l.log_date)) weekendDays.add(l.log_date)
        }
        return weekendDays.size >= BADGE_THRESHOLDS['weekend-warrior']
      },
    })
  }

  if (scopes.has('streak')) {
    const best = Math.max(initial.bestStreak, profile.longest_streak, effectiveStreak(profile))
    if (best >= BADGE_THRESHOLDS['streak-7']) checks.push({ id: 'streak-7', passes: async () => true })
    if (best >= BADGE_THRESHOLDS['streak-14']) checks.push({ id: 'streak-14', passes: async () => true })
    if (best >= BADGE_THRESHOLDS['streak-30']) checks.push({ id: 'streak-30', passes: async () => true })
    if (best >= BADGE_THRESHOLDS['streak-100']) checks.push({ id: 'streak-100', passes: async () => true })
  }

  if (scopes.has('social')) {
    if (supabase) {
      // Social tables are locked behind RLS in Postgres; unlock_badge re-verifies server-side.
      for (const id of SOCIAL_BADGE_IDS) {
        if (!held.has(id)) await tryUnlock(id)
      }
    } else {
      checks.push(
        {
          id: 'squad-founder',
          passes: async () =>
            (await table<{ id: string; user_id: string }>('squad_members').count(byUser(userId))) > 0,
        },
        {
          id: 'cheerleader',
          passes: async () => {
            const [nudgesSent, kudosSent] = await Promise.all([
              table<{ id: string; sender_user_id: string }>('squad_nudges').count([
                { column: 'sender_user_id', op: 'eq', value: userId },
              ]),
              table<{ id: string; sender_user_id: string }>('profile_kudos').count([
                { column: 'sender_user_id', op: 'eq', value: userId },
              ]),
            ])
            return nudgesSent + kudosSent >= BADGE_THRESHOLDS.cheerleader
          },
        },
        {
          id: 'crowd-favorite',
          passes: async () => {
            const received = await table<{ id: string; recipient_user_id: string }>('profile_kudos').count([
              { column: 'recipient_user_id', op: 'eq', value: userId },
            ])
            return received >= BADGE_THRESHOLDS['crowd-favorite']
          },
        },
      )
    }
  }

  for (const check of checks) {
    if (!held.has(check.id) && (await check.passes())) await tryUnlock(check.id)
  }

  // Level checks run after XP-paying badges in case a badge pushed the user up a level.
  if (scopes.has('streak') || unlockedBadges.length > 0) {
    if (level >= BADGE_THRESHOLDS['level-5']) await tryUnlock('level-5')
    if (level >= BADGE_THRESHOLDS['level-10']) await tryUnlock('level-10')
    if (level >= BADGE_THRESHOLDS['level-15']) await tryUnlock('level-15')
  }

  return { unlockedBadges, xpGained, totalXp, level }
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
   * Record an activity, then evaluate all eligible standard & hidden badges.
   */
  async award(userId: string, profile: Profile, event: XpEvent, sourceId: string): Promise<AwardResult> {
    const activity = await gamificationService.recordActivity(userId, event, sourceId)
    const scopes = new Set<BadgeScope>(['streak'])
    if (event === 'pomodoro_completed' || event === 'study_session') scopes.add('focus')
    if (event === 'habit_completed') scopes.add('habits')

    const bestStreak = activity.streak
      ? activity.streak.patch.longest_streak
      : Math.max(profile.longest_streak, effectiveStreak(profile))

    const badgeCheck = await evaluateBadges(
      userId,
      profile,
      { totalXp: activity.totalXp, level: activity.level, bestStreak },
      scopes,
    )

    return {
      xpGained: activity.awarded + badgeCheck.xpGained,
      leveledUpTo: badgeCheck.level > profile.level ? badgeCheck.level : null,
      unlockedBadges: badgeCheck.unlockedBadges,
      streak: activity.streak,
      totalXp: badgeCheck.totalXp,
      level: badgeCheck.level,
    }
  },

  /**
   * Check & unlock any newly earned badges across the requested scopes
   * (used for social actions, habit creation, and passive checks on /achievements).
   */
  async syncBadges(
    userId: string,
    profile: Profile,
    scopes: BadgeScope[] = ['focus', 'habits', 'streak', 'social'],
  ): Promise<AwardResult> {
    const badgeCheck = await evaluateBadges(
      userId,
      profile,
      {
        totalXp: profile.xp,
        level: profile.level,
        bestStreak: Math.max(profile.longest_streak, effectiveStreak(profile)),
      },
      new Set(scopes),
    )

    return {
      xpGained: badgeCheck.xpGained,
      leveledUpTo: badgeCheck.level > profile.level ? badgeCheck.level : null,
      unlockedBadges: badgeCheck.unlockedBadges,
      streak: null,
      totalXp: badgeCheck.totalXp,
      level: badgeCheck.level,
    }
  },
}
