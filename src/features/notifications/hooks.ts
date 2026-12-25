import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as React from 'react'
import { useAuth } from '@/app/providers/auth-provider'
import { useRealtimeTable } from '@/hooks/use-realtime'
import { isWebPushConfigured } from '@/lib/env'
import { queryKeys } from '@/lib/query-keys'
import { todayKey } from '@/lib/utils'
import { habitsService } from '@/services/habits-service'
import { notificationsService } from '@/services/notifications-service'
import { pushService } from '@/services/push-service'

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
