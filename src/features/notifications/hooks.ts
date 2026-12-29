import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { useAuth } from '@/app/providers/auth-provider'
import { useRealtimeTable } from '@/hooks/use-realtime'
import { isWebPushConfigured } from '@/lib/env'
import { queryKeys } from '@/lib/query-keys'
import { todayKey } from '@/lib/utils'
import { habitsService } from '@/services/habits-service'
import { notificationsService } from '@/services/notifications-service'
import { pushService } from '@/services/push-service'

const SAFE_ACTION_PREFIXES = [
  '/app',
  '/app/focus',
  '/app/habits',
  '/app/squad',
  '/app/achievements',
  '/app/profile',
  '/app/settings',
]

export function sanitizeNotificationActionUrl(raw: string | null): string | null {
  if (!raw) return null
  const path = raw.split(/[?#]/)[0] ?? ''
  if (SAFE_ACTION_PREFIXES.includes(path)) return raw
  return '/app'
}

export function useNotifications() {
  const { user } = useAuth()
  const userId = user?.id
  useRealtimeTable('notifications', userId, userId ? queryKeys.notifications(userId) : [])
  return useQuery({
    queryKey: queryKeys.notifications(userId ?? ''),
    queryFn: () => notificationsService.list(userId!),
    enabled: Boolean(userId),
  })
}

export function useNotificationActions() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.notifications(user!.id) })
  }
  const markRead = useMutation({
    mutationFn: (id: string) => notificationsService.markRead(id),
    onSuccess: invalidate,
  })
  const markAllRead = useMutation({
    mutationFn: () => notificationsService.markAllRead(user!.id),
    onSuccess: invalidate,
  })
  const remove = useMutation({
    mutationFn: (id: string) => notificationsService.remove(id),
    onSuccess: invalidate,
  })
  return { markRead, markAllRead, remove }
}

/**
 * Generates today's habit & streak-at-risk reminders once per app session.
 */
export function useReminderGeneration() {
  const { user, profile } = useAuth()
  const queryClient = useQueryClient()
  const ranRef = React.useRef(false)

  React.useEffect(() => {
    if (ranRef.current || !user || !profile) return
    ranRef.current = true
    const today = todayKey()
    void Promise.all([
      habitsService.list(user.id),
      habitsService.listLogs(user.id, today, today),
    ])
      .then(([habits, habitLogs]) =>
        notificationsService.generateReminders(user.id, {
          profile,
          habits,
          habitLogs,
          prefs: profile.notification_prefs,
        }),
      )
      .then((fresh) => {
        if (fresh.length > 0) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.notifications(user.id) })
        }
      })
      .catch((error) => console.error('[reminders]', error))
  }, [user, profile, queryClient])
}

/**
 * Keeps this device's Web Push subscription synced with Supabase whenever
 * the user has push enabled and browser permission is already granted.
 */
export function usePushSubscriptionSync() {
  const { user, profile } = useAuth()
  const syncedUserRef = React.useRef<string | null>(null)
  const pushEnabled = Boolean(profile?.notification_prefs?.push_enabled)

  React.useEffect(() => {
    if (!isWebPushConfigured || !user || !pushEnabled) return
    if (syncedUserRef.current === user.id) return
    syncedUserRef.current = user.id

    void pushService.syncSubscriptionIfGranted().catch((error) => {
      console.error('[push] failed to sync subscription', error)
    })
  }, [user, pushEnabled])
}

/**
 * Surfaces newly arriving live squad/friend/focus notifications as in-app toasts
 * and immediately refreshes squad & friend queries so standings, CoFocusBar,
 * and pending requests stay in sync without requiring a manual reload.
 */
export function useLiveSquadNotificationToasts() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: notifications, isSuccess } = useNotifications()
  const seenIdsRef = React.useRef<Set<string> | null>(null)
  const seenUserIdRef = React.useRef<string | null>(null)

  React.useEffect(() => {
    if (!user?.id) {
      seenIdsRef.current = null
      seenUserIdRef.current = null
      return
    }
    if (seenUserIdRef.current !== user.id) {
      seenIdsRef.current = null
      seenUserIdRef.current = user.id
    }
    if (!isSuccess || !notifications) return

    if (seenIdsRef.current === null) {
      seenIdsRef.current = new Set(notifications.map((n) => n.id))
      return
    }

    const freshSquad = notifications.filter(
      (n) => !seenIdsRef.current!.has(n.id) && n.read_at === null && n.kind === 'squad',
    )
    for (const n of notifications) seenIdsRef.current.add(n.id)

    if (freshSquad.length === 0) return

    void queryClient.invalidateQueries({ queryKey: queryKeys.squad(user.id) })
    void queryClient.invalidateQueries({ queryKey: queryKeys.friends(user.id) })

    for (const item of freshSquad.slice(0, 2)) {
      const target = sanitizeNotificationActionUrl(item.action_url)
      toast.info(item.title, {
        id: `live-notif-${item.id}`,
        description: item.body ?? undefined,
        action: target
          ? {
              label: 'Open',
              onClick: () => navigate(target),
            }
          : undefined,
      })
    }
  }, [user?.id, isSuccess, notifications, queryClient, navigate])
}
