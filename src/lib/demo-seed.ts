import { setHours, setMinutes, subDays } from 'date-fns'
import { localDb } from '@/lib/local-db'
import { randomCode } from '@/lib/squads'
import { toDateKey } from '@/lib/utils'
import { ACTIVITY_RULES } from '@/services/gamification-service'

const SEED_FLAG = 'studentos.demo.seeded.v2'
const SQUAD_FLAG = 'studentos.demo.seeded.squad.v2'
const PEERS_FLAG = 'studentos.demo.seeded.peers.v1'
const SOCIAL_PROFILES_FLAG = 'studentos.demo.seeded.social.v1'
const HIDDEN_BADGES_FLAG = 'studentos.demo.seeded.hidden_badges.v1'
const FRIENDS_FLAG = 'studentos.demo.seeded.friends.v1'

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
  seedSocialProfiles(userId)
  seedHiddenBadges(userId)
  seedFriends(userId)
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

function seedSocialProfiles(userId: string): void {
  if (readFlag(SOCIAL_PROFILES_FLAG)) return
  writeFlag(SOCIAL_PROFILES_FLAG)

  const now = new Date()
  const defaultVis = {
    show_heatmap: true,
    show_badges: true,
    show_focus_hours: true,
    show_activity: true,
  }

  const peerEnrichments = [
    {
      id: 'demo-peer-thandi',
      banner_theme: 'ember',
      avatar_preset: 'flame--ember',
      bio: 'Final-year Engineering. Protecting my morning Pomodoro streak and pushing for Level 10.',
      status_emoji: '🍅',
      status_text: 'Deep in a 25/5 block',
      goals: ['focus', 'accountability'],
      pinned_badges: ['first-pomodoro', 'streak-7', 'focus-10h'],
      badges: [
        { id: 'first-pomodoro', daysAgo: 28 },
        { id: 'streak-7', daysAgo: 10 },
        { id: 'focus-10h', daysAgo: 4 },
        { id: 'level-5', daysAgo: 2 },
      ],
      sessions: [
        { daysAgo: 0, mins: 75 },
        { daysAgo: 1, mins: 100 },
        { daysAgo: 2, mins: 50 },
        { daysAgo: 3, mins: 75 },
        { daysAgo: 4, mins: 50 },
        { daysAgo: 6, mins: 120 },
        { daysAgo: 8, mins: 60 },
        { daysAgo: 10, mins: 90 },
        { daysAgo: 12, mins: 45 },
        { daysAgo: 14, mins: 75 },
        { daysAgo: 18, mins: 50 },
        { daysAgo: 21, mins: 90 },
        { daysAgo: 25, mins: 50 },
      ],
    },
    {
      id: 'demo-peer-lebo',
      banner_theme: 'mint',
      avatar_preset: 'headset--mint',
      bio: 'Lo-fi beats, long deep-work blocks, and steady weekly habits.',
      status_emoji: '🎧',
      status_text: 'No distractions mode',
      goals: ['focus', 'balance'],
      pinned_badges: ['first-pomodoro', 'habit-builder'],
      badges: [
        { id: 'first-pomodoro', daysAgo: 24 },
        { id: 'habit-builder', daysAgo: 7 },
      ],
      sessions: [
        { daysAgo: 0, mins: 50 },
        { daysAgo: 2, mins: 75 },
        { daysAgo: 3, mins: 50 },
        { daysAgo: 5, mins: 25 },
        { daysAgo: 7, mins: 90 },
        { daysAgo: 9, mins: 50 },
        { daysAgo: 13, mins: 60 },
        { daysAgo: 16, mins: 40 },
        { daysAgo: 20, mins: 75 },
      ],
    },
    {
      id: 'demo-peer-sipho',
      banner_theme: 'ocean',
      avatar_preset: 'rocket--ocean',
      bio: 'Just getting started with structured study sprints. Always down for a focus invite.',
      status_emoji: '☕',
      status_text: 'Warming up for exam week',
      goals: ['productivity', 'grades'],
      pinned_badges: ['first-pomodoro'],
      badges: [{ id: 'first-pomodoro', daysAgo: 6 }],
      sessions: [
        { daysAgo: 1, mins: 25 },
        { daysAgo: 4, mins: 50 },
        { daysAgo: 6, mins: 25 },
      ],
    },
    {
      id: 'demo-peer-zola',
      banner_theme: 'cosmic',
      avatar_preset: 'code--cosmic',
      bio: 'Building side projects and looking for an accountability squad.',
      status_emoji: '🌙',
      status_text: 'Open to squad invites',
      goals: ['accountability', 'focus'],
      pinned_badges: ['first-pomodoro', 'streak-7'],
      badges: [
        { id: 'first-pomodoro', daysAgo: 19 },
        { id: 'streak-7', daysAgo: 3 },
      ],
      sessions: [
        { daysAgo: 0, mins: 50 },
        { daysAgo: 1, mins: 50 },
        { daysAgo: 3, mins: 75 },
        { daysAgo: 5, mins: 45 },
        { daysAgo: 11, mins: 60 },
        { daysAgo: 15, mins: 90 },
      ],
    },
  ]

  for (const peer of peerEnrichments) {
    if (localDb.get('profiles', peer.id)) {
      localDb.update('profiles', peer.id, {
        banner_theme: peer.banner_theme,
        avatar_preset: peer.avatar_preset,
        bio: peer.bio,
        status_emoji: peer.status_emoji,
        status_text: peer.status_text,
        goals: peer.goals,
        pinned_badges: peer.pinned_badges,
        profile_visibility: defaultVis,
      })
    }

    const mine = [{ column: 'user_id', op: 'eq' as const, value: peer.id }]
    if (localDb.list('achievements', { filters: mine }).length === 0) {
      for (const badge of peer.badges) {
        localDb.insert('achievements', {
          user_id: peer.id,
          badge_id: badge.id,
          unlocked_at: subDays(now, badge.daysAgo).toISOString(),
        })
      }
    }

    if (localDb.list('study_sessions', { filters: mine }).length === 0) {
      for (const s of peer.sessions) {
        const startedAt = at(subDays(now, s.daysAgo), 15)
        localDb.insert('study_sessions', {
          user_id: peer.id,
          started_at: startedAt,
          ended_at: at(subDays(now, s.daysAgo), 16),
          minutes: s.mins,
          source: 'pomodoro',
          module_id: null,
          assignment_id: null,
          distractions: 0,
          notes: null,
        })
      }
    }
  }

  // Ensure the demo user has curated social profile fields too.
  if (localDb.get('profiles', userId)) {
    const me = localDb.get<{ id: string; created_at: string; updated_at: string; banner_theme?: string }>(
      'profiles',
      userId,
    )
    if (!me?.banner_theme) {
      localDb.update('profiles', userId, {
        bio: 'CS student building consistent daily focus blocks and protecting the streak.',
        status_emoji: '🎧',
        status_text: 'Grinding algorithms',
        banner_theme: 'aurora',
        avatar_preset: 'moon--aurora',
        pinned_badges: ['first-pomodoro', 'streak-7', 'level-5'],
        profile_visibility: defaultVis,
      })
    }
  }

  // Seed friendly sample kudos reactions so profiles immediately feel alive.
  if (localDb.list('profile_kudos').length === 0) {
    const samples = [
      { sender: 'demo-peer-thandi', recipient: userId, kind: 'fire', hoursAgo: 5 },
      { sender: 'demo-peer-lebo', recipient: userId, kind: 'clap', hoursAgo: 28 },
      { sender: 'demo-peer-sipho', recipient: userId, kind: 'target', hoursAgo: 54 },
      { sender: 'demo-peer-lebo', recipient: 'demo-peer-thandi', kind: 'fire', hoursAgo: 12 },
      { sender: 'demo-peer-thandi', recipient: 'demo-peer-lebo', kind: 'bolt', hoursAgo: 30 },
      { sender: 'demo-peer-thandi', recipient: 'demo-peer-zola', kind: 'clap', hoursAgo: 40 },
    ]
    for (const k of samples) {
      localDb.insert('profile_kudos', {
        sender_user_id: k.sender,
        recipient_user_id: k.recipient,
        kind: k.kind,
        created_at: new Date(now.getTime() - k.hoursAgo * 60 * 60 * 1000).toISOString(),
      })
    }
  }
}

function seedHiddenBadges(userId: string): void {
  if (readFlag(HIDDEN_BADGES_FLAG)) return
  writeFlag(HIDDEN_BADGES_FLAG)

  const now = new Date()
  const grant = (uid: string, badgeId: string, daysAgo: number) => {
    const existing = localDb.list<{ id: string; created_at: string; updated_at: string; badge_id: string }>(
      'achievements',
      { filters: [{ column: 'user_id', op: 'eq', value: uid }] },
    )
    if (!existing.some((row) => row.badge_id === badgeId)) {
      localDb.insert('achievements', {
        user_id: uid,
        badge_id: badgeId,
        unlocked_at: subDays(now, daysAgo).toISOString(),
      })
    }
  }

  grant(userId, 'night-owl', 3)
  grant(userId, 'squad-founder', 20)
  grant('demo-peer-thandi', 'pomodoro-hat-trick', 5)
}

function seedFriends(userId: string): void {
  if (readFlag(FRIENDS_FLAG)) return
  writeFlag(FRIENDS_FLAG)

  if (localDb.list('friendships').length > 0) return

  const now = new Date()
  localDb.insert('friendships', {
    requester_user_id: userId,
    addressee_user_id: 'demo-peer-thandi',
    status: 'accepted',
    created_at: subDays(now, 16).toISOString(),
    responded_at: subDays(now, 16).toISOString(),
  })
  localDb.insert('friendships', {
    requester_user_id: 'demo-peer-lebo',
    addressee_user_id: userId,
    status: 'accepted',
    created_at: subDays(now, 12).toISOString(),
    responded_at: subDays(now, 12).toISOString(),
  })
  localDb.insert('friendships', {
    requester_user_id: 'demo-peer-zola',
    addressee_user_id: userId,
    status: 'pending',
    created_at: subDays(now, 1).toISOString(),
    responded_at: null,
  })
}
