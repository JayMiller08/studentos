import type { RealtimeChannel } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import * as React from 'react'
import { useAuth } from '@/app/providers/auth-provider'
import { DEEP_WORK_STALE_AFTER_MS } from '@/features/focus/use-deep-work'
import { useMySquad } from '@/features/squad/hooks'
import { queryKeys } from '@/lib/query-keys'
import { supabase } from '@/lib/supabase'
import { type FocusStatusInput, squadService } from '@/services/squad-service'

const HEARTBEAT_MS = 45_000
export const FOCUS_TIMER_CHANGE_EVENT = 'studentos:focus-timer-change'

function pomodoroStateKey(userId?: string): string {
  return userId ? `studentos.focus.${userId}.state` : 'studentos.focus.state'
}

function deepWorkStateKey(userId?: string): string {
  return userId ? `studentos.focus.${userId}.deepwork` : 'studentos.focus.deepwork'
}

/**
 * Reads the currently running Pomodoro (focus phase) or Deep Work timer from
 * localStorage so live squad co-focus presence stays active even when the user
 * navigates away from `/app/focus`.
 */
export function readActiveLocalFocus(userId: string | undefined, now = Date.now()): FocusStatusInput | null {
  if (!userId) return null
  try {
    const rawPomo = localStorage.getItem(pomodoroStateKey(userId))
    if (rawPomo) {
      const parsed = JSON.parse(rawPomo) as {
        phase?: string
        status?: string
        startedAtIso?: string | null
        endsAt?: number | null
      }
      if (
        parsed.status === 'running' &&
        parsed.phase === 'focus' &&
        typeof parsed.startedAtIso === 'string' &&
        (parsed.endsAt === null || parsed.endsAt === undefined || parsed.endsAt > now)
      ) {
        return {
          mode: 'pomodoro',
          startedAt: parsed.startedAtIso,
          endsAt: typeof parsed.endsAt === 'number' ? new Date(parsed.endsAt).toISOString() : null,
        }
      }
    }
  } catch {
    // Ignore corrupt or blocked storage.
  }

  try {
    const rawDeep = localStorage.getItem(deepWorkStateKey(userId))
    if (rawDeep) {
      const parsed = JSON.parse(rawDeep) as { startedAt?: number | null }
      if (
        typeof parsed.startedAt === 'number' &&
        now - parsed.startedAt <= DEEP_WORK_STALE_AFTER_MS
      ) {
        return {
          mode: 'deep_work',
          startedAt: new Date(parsed.startedAt).toISOString(),
          endsAt: null,
        }
      }
    }
  } catch {
    // Ignore corrupt or blocked storage.
  }

  return null
}

/**
 * Joins the squad's handle-only Realtime Broadcast channel so live co-focus
 * updates and nudges refresh standings immediately without relying on polling.
 */
export function useSquadChannel(squadId: string | undefined) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const channelRef = React.useRef<RealtimeChannel | null>(null)

  React.useEffect(() => {
    if (!supabase || !squadId || !user) return
    const client = supabase
    const channel = client
      .channel(`squad:${squadId}`)
      .on('broadcast', { event: 'squad_update' }, () => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.squad(user.id) })
      })
      .subscribe()
    channelRef.current = channel

    return () => {
      channelRef.current = null
      void client.removeChannel(channel)
    }
  }, [squadId, user, queryClient])

  const broadcastUpdate = React.useCallback(() => {
    void channelRef.current?.send({
      type: 'broadcast',
      event: 'squad_update',
      payload: { at: Date.now() },
    })
  }, [])

  return { broadcastUpdate }
}

/**
 * Publishes the caller's live Pomodoro/Deep Work status to their squad (when
 * opted in via `notification_prefs.share_focus_status`), sends a 45s heartbeat
 * while active, and clears on stop/unmount/pagehide.
 */
export function usePublishFocusPresence(
  squadId: string | undefined,
  activeStatus: FocusStatusInput | null,
) {
  const { user, profile } = useAuth()
  const queryClient = useQueryClient()
  const { broadcastUpdate } = useSquadChannel(squadId)
  const shareEnabled = profile?.notification_prefs.share_focus_status !== false
  const effectiveStatus = squadId && shareEnabled ? activeStatus : null
  const mode = effectiveStatus?.mode ?? null
  const startedAt = effectiveStatus?.startedAt ?? null
  const endsAt = effectiveStatus?.endsAt ?? null
  const wasPublishedRef = React.useRef(false)

  React.useEffect(() => {
    if (!user || !squadId) return

    const publish = (status: FocusStatusInput | null) => {
      void squadService
        .setFocusStatus(user.id, status)
        .then(() => {
          broadcastUpdate()
          void queryClient.invalidateQueries({ queryKey: queryKeys.squadBoard(user.id) })
        })
        .catch((error) => console.error('[squad-presence]', error))
    }

    if (!mode || !startedAt) {
      if (wasPublishedRef.current) {
        wasPublishedRef.current = false
        publish(null)
      }
      return
    }

    wasPublishedRef.current = true
    const payload: FocusStatusInput = { mode, startedAt, endsAt }
    publish(payload)
    const heartbeat = window.setInterval(() => publish(payload), HEARTBEAT_MS)
    const onHide = () => {
      wasPublishedRef.current = false
      void squadService.setFocusStatus(user.id, null).catch(() => {})
    }
    window.addEventListener('pagehide', onHide)

    return () => {
      window.clearInterval(heartbeat)
      window.removeEventListener('pagehide', onHide)
      if (wasPublishedRef.current) {
        wasPublishedRef.current = false
        publish(null)
      }
    }
  }, [user, squadId, mode, startedAt, endsAt, broadcastUpdate, queryClient])

  return { broadcastUpdate }
}

/**
 * Mounted once in AppLayout so live focus presence (and squadmates' focus-start
 * notifications) work continuously while any Pomodoro or Deep Work session runs,
 * regardless of which `/app/*` page the user visits.
 */
export function useGlobalFocusPresence() {
  const { user } = useAuth()
  const userId = user?.id
  const squad = useMySquad()
  const [active, setActive] = React.useState<FocusStatusInput | null>(() =>
    readActiveLocalFocus(userId),
  )

  React.useEffect(() => {
    const sync = () => {
      const next = readActiveLocalFocus(userId)
      setActive((prev) => {
        if (
          prev?.mode === next?.mode &&
          prev?.startedAt === next?.startedAt &&
          (prev?.endsAt ?? null) === (next?.endsAt ?? null)
        ) {
          return prev
        }
        return next
      })
    }

    sync()
    window.addEventListener(FOCUS_TIMER_CHANGE_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(FOCUS_TIMER_CHANGE_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [userId])

  // Clear automatically when a running Pomodoro's end time passes while away from FocusPage.
  React.useEffect(() => {
    if (!active?.endsAt) return
    const delay = Math.max(0, Date.parse(active.endsAt) - Date.now()) + 250
    const timer = window.setTimeout(() => {
      setActive(readActiveLocalFocus(userId))
    }, delay)
    return () => window.clearTimeout(timer)
  }, [active?.endsAt, userId])

  return usePublishFocusPresence(squad.data?.id, active)
}
