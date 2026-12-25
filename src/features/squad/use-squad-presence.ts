import type { RealtimeChannel } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import * as React from 'react'
import { useAuth } from '@/app/providers/auth-provider'
import { queryKeys } from '@/lib/query-keys'
import { supabase } from '@/lib/supabase'
import { type FocusStatusInput, squadService } from '@/services/squad-service'

const HEARTBEAT_MS = 45_000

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
      publish(null)
      return
    }

    const payload: FocusStatusInput = { mode, startedAt, endsAt }
    publish(payload)
    const heartbeat = window.setInterval(() => publish(payload), HEARTBEAT_MS)
    const onHide = () => {
      void squadService.setFocusStatus(user.id, null).catch(() => {})
    }
    window.addEventListener('pagehide', onHide)

    return () => {
      window.clearInterval(heartbeat)
      window.removeEventListener('pagehide', onHide)
      void squadService.setFocusStatus(user.id, null).catch(() => {})
    }
  }, [user, squadId, mode, startedAt, endsAt, broadcastUpdate, queryClient])

  return { broadcastUpdate }
}
