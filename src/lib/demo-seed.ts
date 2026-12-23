import { setHours, setMinutes, subDays } from 'date-fns'
import { localDb } from '@/lib/local-db'
import { randomCode } from '@/lib/squads'
import { toDateKey } from '@/lib/utils'
import { ACTIVITY_RULES } from '@/services/gamification-service'

const SEED_FLAG = 'studentos.demo.seeded.v2'
const SQUAD_FLAG = 'studentos.demo.seeded.squad.v2'
const PEERS_FLAG = 'studentos.demo.seeded.peers.v1'

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function writeFlag(key: string): void {
  try {
    localStorage.setItem(key, '1')
  } catch {
    // Storage blocked — demo still renders in memory if possible.
  }
}

function at(date: Date, hours: number, minutes = 0): string {
  return setMinutes(setHours(date, hours), minutes).toISOString()
}

/**
 * Seeds a focused demo workspace covering only the four core pillars:
 * Focus sessions, Habits + logs, Achievements + XP ledger, and Squads
 * (including live co-focus status and sample nudges).
 */
export function ensureDemoSeed(userId: string): void {
  seedCore(userId)
  seedSquad(userId)
  seedPeerProfiles()
}

function seedCore(userId: string): void {
  if (readFlag(SEED_FLAG)) return
  writeFlag(SEED_FLAG)

  const mine = [{ column: 'user_id', op: 'eq' as const, value: userId }]
  if (localDb.list('habits', { filters: mine }).length > 0) return

  const now = new Date()

  // Focus session history
  const sessionPlan = [
    { daysAgo: 0, minutes: 25, distractions: 1, source: 'pomodoro' as const },
    { daysAgo: 1, minutes: 75, distractions: 2, source: 'pomodoro' as const },
    { daysAgo: 2, minutes: 50, distractions: 0, source: 'deep_work' as const },
    { daysAgo: 3, minutes: 100, distractions: 3, source: 'pomodoro' as const },
    { daysAgo: 5, minutes: 50, distractions: 1, source: 'deep_work' as const },
    { daysAgo: 6, minutes: 25, distractions: 0, source: 'pomodoro' as const },
  ]
  for (const entry of sessionPlan) {
    const startedAt = at(subDays(now, entry.daysAgo), 16)
    const session = localDb.insert<{ id: string; created_at: string; updated_at: string }>('study_sessions', {
      user_id: userId,
      started_at: startedAt,
      ended_at: at(subDays(now, entry.daysAgo), 17),
      minutes: entry.minutes,
      source: entry.source,
      module_id: null,
      assignment_id: null,
      distractions: entry.distractions,
      notes: null,
    })
    if (entry.source === 'pomodoro') {
      localDb.insert('pomodoro_sessions', {
        user_id: userId,
        study_session_id: session.id,
        kind: 'focus',
        planned_minutes: entry.minutes,
        actual_minutes: entry.minutes,
        completed: true,
        started_at: startedAt,
      })
      localDb.insert('xp_ledger', {
        user_id: userId,
        event: 'pomodoro_completed',
        source_id: session.id,
        amount: ACTIVITY_RULES.pomodoro_completed.amount,
        created_at: startedAt,
      })
    } else {
      localDb.insert('xp_ledger', {
        user_id: userId,
        event: 'study_session',
        source_id: session.id,
        amount: ACTIVITY_RULES.study_session.amount,
        created_at: startedAt,
      })
    }
  }

  // Habits with 14 days of history (including a multi-count daily habit)
  const habits = [
    { name: 'Morning focus block', emoji: '⏱️', color: '#2563eb', cadence: 'daily' as const, target: 1, hitRate: 0.8 },
    { name: 'Drink water', emoji: '💧', color: '#0891b2', cadence: 'daily' as const, target: 4, hitRate: 0.65 },
    { name: 'Exercise / walk', emoji: '🏃', color: '#16a34a', cadence: 'daily' as const, target: 1, hitRate: 0.5 },
    { name: 'Evening stretch', emoji: '🧘', color: '#4f46e5', cadence: 'daily' as const, target: 1, hitRate: 0.6 },
  ]
  habits.forEach((def, index) => {
    const habit = localDb.insert<{ id: string; created_at: string; updated_at: string }>('habits', {
      user_id: userId,
      name: def.name,
      emoji: def.emoji,
      color: def.color,
      cadence: def.cadence,
      target_count: def.target,
      reminder_time: null,
      archived: false,
      sort_order: index,
    })
    for (let daysAgo = 1; daysAgo <= 14; daysAgo += 1) {
      if ((daysAgo * 7 + index * 3) % 10 < def.hitRate * 10) {
        const dayKey = toDateKey(subDays(now, daysAgo))
        localDb.insert('habit_logs', {
          user_id: userId,
          habit_id: habit.id,
          log_date: dayKey,
          count: def.target,
        })
        localDb.insert('xp_ledger', {
          user_id: userId,
          event: 'habit_completed',
          source_id: `${habit.id}:${dayKey}`,
          amount: ACTIVITY_RULES.habit_completed.amount,
          created_at: new Date(`${dayKey}T09:00:00`).toISOString(),
        })
      }
    }
  })

  // Badges plausibly earned
  const earned: Array<[string, number]> = [
    ['first-pomodoro', 30],
    ['streak-7', 5],
    ['level-5', 2],
  ]
  for (const [badgeId, daysAgo] of earned) {
    localDb.insert('achievements', {
      user_id: userId,
      badge_id: badgeId,
      unlocked_at: subDays(now, daysAgo).toISOString(),
    })
  }
}

function seedSquad(userId: string): void {
  if (readFlag(SQUAD_FLAG)) return
  writeFlag(SQUAD_FLAG)

  const mine = [{ column: 'user_id', op: 'eq' as const, value: userId }]
  if (localDb.list('squad_members', { filters: mine }).length > 0) return

  const now = new Date()
  const squad = localDb.insert<{ id: string; created_at: string; updated_at: string }>('squads', {
    name: 'Focus Crew',
    join_code: randomCode(),
    created_by: userId,
  })
  const member = (fields: Record<string, unknown>, daysAgo: number) =>
    localDb.insert('squad_members', {
      squad_id: squad.id,
      joined_at: subDays(now, daysAgo).toISOString(),
      ...fields,
    })

  member({ user_id: userId, handle: 'night_owl', role: 'owner' }, 20)
  member(
    {
      user_id: 'demo-peer-thandi',
      handle: 'thandi_m',
      role: 'member',
      demo_weekly_xp: 240,
      demo_streak: 9,
      focus_mode: 'pomodoro',
      focus_started_at: new Date(now.getTime() - 11 * 60 * 1000).toISOString(),
      focus_ends_at: new Date(now.getTime() + 14 * 60 * 1000).toISOString(),
      focus_updated_at: now.toISOString(),
    },
    18,
  )
  member(
    {
      user_id: 'demo-peer-lebo',
      handle: 'lebo_k',
      role: 'member',
      demo_weekly_xp: 185,
      demo_streak: 4,
      focus_mode: 'deep_work',
      focus_started_at: new Date(now.getTime() - 32 * 60 * 1000).toISOString(),
      focus_ends_at: null,
      focus_updated_at: now.toISOString(),
    },
    15,
  )
  member(
    {
      user_id: 'demo-peer-sipho',
      handle: 'sipho22',
      role: 'member',
      demo_weekly_xp: 60,
      demo_streak: 0,
    },
    6,
  )

  localDb.insert('squad_nudges', {
    squad_id: squad.id,
    sender_user_id: 'demo-peer-thandi',
    sender_handle: 'thandi_m',
    recipient_user_id: userId,
    recipient_handle: 'night_owl',
    kind: 'cheer',
  })
}

function seedPeerProfiles(): void {
  if (readFlag(PEERS_FLAG)) return
  writeFlag(PEERS_FLAG)

  const yesterday = toDateKey(subDays(new Date(), 1))
  const peers = [
    { id: 'demo-peer-zola', handle: 'zola_dev', level: 4, current_streak: 6, longest_streak: 11, xp: 1450 },
    { id: 'demo-peer-thandi', handle: 'thandi_m', level: 6, current_streak: 9, longest_streak: 18, xp: 3120 },
    { id: 'demo-peer-lebo', handle: 'lebo_k', level: 4, current_streak: 4, longest_streak: 9, xp: 1620 },
    { id: 'demo-peer-sipho', handle: 'sipho22', level: 2, current_streak: 0, longest_streak: 3, xp: 410 },
  ]

  for (const peer of peers) {
    if (localDb.get('profiles', peer.id)) continue
    localDb.insert('profiles', {
      id: peer.id,
      email: `${peer.handle}@demo.invalid`,
      handle: peer.handle,
      full_name: null,
      avatar_url: null,
      university: null,
      degree: null,
      semester: null,
      timezone: 'UTC',
      goals: ['focus'],
      role: 'student',
      plan: 'free',
      xp: peer.xp,
      level: peer.level,
      current_streak: peer.current_streak,
      longest_streak: peer.longest_streak,
      last_active_date: peer.current_streak > 0 ? yesterday : null,
      streak_freezes: 1,
      onboarding_completed: true,
      tours_seen: [],
      tour_replay_hint: false,
      notification_prefs: {
        habits: true,
        study_reminders: true,
        streaks: true,
        squads: true,
        share_focus_status: true,
        email_digest: false,
        push_enabled: false,
      },
      language: 'en',
    })
  }
}
