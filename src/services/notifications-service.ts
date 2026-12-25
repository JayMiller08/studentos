import { parseISO } from 'date-fns'
import { isWebPushConfigured } from '@/lib/env'
import { effectiveStreak } from '@/lib/streak'
import { supabase } from '@/lib/supabase'
import { toDateKey, todayKey } from '@/lib/utils'
import { byUser, table } from '@/services/db'
import type { AppNotification, Habit, HabitLog, NotificationKind, NotificationPrefs, Profile } from '@/types/models'

const notifications = () => table<AppNotification>('notifications')

export interface ReminderContext {
  profile: Profile
  habits: Habit[]
  habitLogs: HabitLog[]
  prefs: NotificationPrefs
}

interface ReminderCandidate {
  kind: NotificationKind
  title: string
  body: string
  action_url: string
}

/**
 * Client-side reminder synthesis for Habits & Streaks (idempotent per day).
 * Server-side cron (`supabase/functions/send-reminders`) mirrors these rules
 * so reminders arrive even when the app is closed.
 */
function buildCandidates(context: ReminderContext, now: Date): ReminderCandidate[] {
  const candidates: ReminderCandidate[] = []
  const today = todayKey()
  const hour = now.getHours()

  // Remind once per day after 17:00 if the user has an active streak not yet protected today.
  if (context.prefs.streaks !== false) {
    const activeStreak = effectiveStreak(context.profile, now)
    if (activeStreak > 0 && context.profile.last_active_date !== today && hour >= 17) {
      candidates.push({
        kind: 'streak',
        title: `Keep your ${activeStreak}-day streak alive`,
        body: 'Complete one habit or a focus session before midnight.',
        action_url: '/app/focus',
      })
    }
  }

  // Daily habit reminder if daily habits remain incomplete today.
  if (context.prefs.habits !== false) {
    const logCounts = new Map<string, number>()
    for (const log of context.habitLogs) {
      if (log.log_date === today) {
        logCounts.set(log.habit_id, (logCounts.get(log.habit_id) ?? 0) + log.count)
      }
    }
    const incompleteDaily = context.habits.filter(
      (habit) => !habit.archived && habit.cadence === 'daily' && (logCounts.get(habit.id) ?? 0) < habit.target_count,
    )
    if (incompleteDaily.length > 0) {
      candidates.push({
        kind: 'habit',
        title:
          incompleteDaily.length === 1
            ? `Habit check-in: ${incompleteDaily[0]!.name}`
            : `${incompleteDaily.length} daily habits left today`,
        body: 'Check them off to earn XP and keep your streak moving.',
        action_url: '/app/habits',
      })
    }
  }

  return candidates
}

export const notificationsService = {
  async list(userId: string): Promise<AppNotification[]> {
    return notifications().list({
      filters: byUser(userId),
      orderBy: { column: 'created_at', ascending: false },
      limit: 50,
    })
  },

  async markRead(id: string): Promise<void> {
    await notifications().update(id, { read_at: new Date().toISOString() })
  },

  /** Single filtered update in Supabase (no N+1 loop); local loop in demo mode. */
  async markAllRead(userId: string): Promise<void> {
    const now = new Date().toISOString()
    if (supabase) {
      const { error } = await supabase
        .from('notifications')
        .update({ read_at: now })
        .eq('user_id', userId)
        .is('read_at', null)
      if (error) throw error
      return
    }
    const unread = await notifications().list({
      filters: byUser(userId, [{ column: 'read_at', op: 'is', value: null }]),
    })
    await Promise.all(unread.map((n) => notifications().update(n.id, { read_at: now })))
  },

  async remove(id: string): Promise<void> {
    await notifications().remove(id)
  },

  async push(
    userId: string,
    input: Omit<ReminderCandidate, 'body'> & { body?: string | null },
  ): Promise<AppNotification> {
    return notifications().insert({
      user_id: userId,
      kind: input.kind,
      title: input.title,
      body: input.body ?? null,
      action_url: input.action_url,
      read_at: null,
      scheduled_for: null,
      sent_at: new Date().toISOString(),
    })
  },

  /** Generate today's habit/streak reminders (idempotent per day). Returns new rows. */
  async generateReminders(userId: string, context: ReminderContext): Promise<AppNotification[]> {
    const now = new Date()
    const existing = await notificationsService.list(userId)
    const today = todayKey()
    const existingKeys = new Set(
      existing
        .filter((n) => toDateKey(parseISO(n.created_at)) === today)
        .map((n) => `${n.kind}:${n.action_url ?? ''}`),
    )

    const fresh: AppNotification[] = []
    for (const candidate of buildCandidates(context, now)) {
      const key = `${candidate.kind}:${candidate.action_url}`
      if (existingKeys.has(key)) continue
      existingKeys.add(key)
      fresh.push(
        await notifications().insert({
          user_id: userId,
          kind: candidate.kind,
          title: candidate.title,
          body: candidate.body,
          action_url: candidate.action_url,
          read_at: null,
          scheduled_for: null,
          sent_at: now.toISOString(),
        }),
      )
    }

    if (
      fresh.length > 0 &&
      !isWebPushConfigured &&
      context.prefs.push_enabled &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted'
    ) {
      for (const notification of fresh.slice(0, 3)) {
        try {
          new Notification('StudentOS', { body: notification.title, tag: notification.id })
        } catch {
          // Android Chrome may require SW-based notifications; in-app bell remains authoritative.
        }
      }
    }

    return fresh
  },
}
