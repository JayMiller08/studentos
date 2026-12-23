/**
 * Domain models for the focused StudentOS app:
 * Auth/Profile, Focus/Timers, Habits, Streaks/Gamification, Squads, Notifications.
 */

// ── Shared primitives ────────────────────────────────────────────────────

export interface BaseRow {
  id: string
  created_at: string
  updated_at: string
}

export interface UserOwnedRow extends BaseRow {
  user_id: string
}

export type Plan = 'free' | 'pro' | 'elite'
export type Role = 'student' | 'admin'

export type BannerThemeId =
  | 'aurora'
  | 'midnight'
  | 'ember'
  | 'mint'
  | 'solar'
  | 'cosmic'
  | 'ocean'
  | 'ink'

export type ProfileKudosKind = 'fire' | 'clap' | 'bolt' | 'target'

export interface ProfileVisibility {
  show_heatmap: boolean
  show_badges: boolean
  show_focus_hours: boolean
  show_activity: boolean
}

export const DEFAULT_PROFILE_VISIBILITY: ProfileVisibility = {
  show_heatmap: true,
  show_badges: true,
  show_focus_hours: true,
  show_activity: true,
}

// ── Profile & settings ───────────────────────────────────────────────────

export interface NotificationPrefs {
  habits: boolean
  study_reminders: boolean
  streaks: boolean
  squads: boolean
  share_focus_status: boolean
  email_digest: boolean
  push_enabled: boolean
  // Legacy keys preserved as optional so existing DB rows deserialize cleanly.
  assignments?: boolean
  exams?: boolean
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  habits: true,
  study_reminders: true,
  streaks: true,
  squads: true,
  share_focus_status: true,
  email_digest: false,
  push_enabled: false,
}

export interface Profile extends BaseRow {
  /** Equals the auth user id. */
  id: string
  email: string
  handle?: string | null
  full_name: string | null
  avatar_url: string | null
  university: string | null
  degree: string | null
  semester: number | null
  timezone: string
  timezone_updated_at?: string | null
  goals: string[]
  role: Role
  plan: Plan
  xp: number
  level: number
  current_streak: number
  longest_streak: number
  last_active_date: string | null
  streak_freezes?: number
  onboarding_completed: boolean
  tour_completed?: boolean
  tours_seen: string[]
  tour_replay_hint: boolean
  notification_prefs: NotificationPrefs
  language: string
  bio?: string | null
  status_emoji?: string | null
  status_text?: string | null
  banner_theme?: BannerThemeId
  avatar_preset?: string | null
  pinned_badges?: string[]
  profile_visibility?: ProfileVisibility
}

// ── Focus ────────────────────────────────────────────────────────────────

export type StudySessionSource = 'pomodoro' | 'deep_work' | 'manual'

export interface StudySession extends UserOwnedRow {
  started_at: string
  ended_at: string | null
  minutes: number
  source: StudySessionSource
  module_id: string | null
  assignment_id: string | null
  distractions: number
  notes: string | null
}

export interface PomodoroSession extends UserOwnedRow {
  study_session_id: string | null
  kind: 'focus' | 'short_break' | 'long_break'
  planned_minutes: number
  actual_minutes: number
  completed: boolean
  started_at: string
}

// ── Habits ───────────────────────────────────────────────────────────────

export type HabitCadence = 'daily' | 'weekly' | 'monthly'

export interface Habit extends UserOwnedRow {
  name: string
  emoji: string
  color: string
  cadence: HabitCadence
  /** Times per cadence period considered "complete". */
  target_count: number
  reminder_time: string | null
  archived: boolean
  sort_order: number
}

export interface HabitLog extends UserOwnedRow {
  habit_id: string
  /** 'yyyy-MM-dd' local day of the log. */
  log_date: string
  count: number
}

// ── Notifications ────────────────────────────────────────────────────────

export type NotificationKind =
  | 'habit'
  | 'study'
  | 'streak'
  | 'squad'
  | 'achievement'
  | 'system'
  // Legacy kinds still readable from existing DB rows during Stage 1.
  | 'assignment_due'
  | 'exam'
  | 'budget'

export interface AppNotification extends UserOwnedRow {
  kind: NotificationKind
  title: string
  body: string | null
  action_url: string | null
  read_at: string | null
  scheduled_for: string | null
  sent_at: string | null
}

// ── Gamification ─────────────────────────────────────────────────────────

export type BadgeCategory = 'focus' | 'habits' | 'streak' | 'social'

export interface BadgeDef {
  id: string
  name: string
  description: string
  emoji: string
  xp_reward: number
  hidden?: boolean
  category?: BadgeCategory
}

export interface Achievement extends UserOwnedRow {
  badge_id: string
  unlocked_at: string
}

/** A row in the XP audit trail. Written only by `award_xp`. */
export interface XpLedgerEntry {
  id: string
  created_at: string
  updated_at?: string
  user_id: string
  event: string
  source_id: string
  amount: number
}
