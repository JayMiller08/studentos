import { useQueryClient } from '@tanstack/react-query'
import type { RealtimeChannel } from '@supabase/supabase-js'
import * as React from 'react'
import { localDb } from '@/lib/local-db'
import { supabase } from '@/lib/supabase'

interface ChannelEntry {
  channel: RealtimeChannel
  listeners: Set<() => void>
}

const registry = new Map<string, ChannelEntry>()
const pendingTeardown = new Map<string, Promise<unknown>>()

/** Long enough to swallow a reconnect replay, short enough to feel live. */
const INVALIDATE_DEBOUNCE_MS = 250

function subscribeShared(
  topic: string,
  tableName: string,
  userId: string,
  onChange: () => void,
): () => void {
  const client = supabase
  if (!client) return () => {}

  let cancelled = false
  let registered = false

  const attach = () => {
    if (cancelled) return
    let entry = registry.get(topic)
    if (!entry) {
      const listeners = new Set<() => void>()
      const channel = client
        .channel(topic)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: tableName, filter: `user_id=eq.${userId}` },
          () => {
            for (const listener of listeners) listener()
          },
        )
        .subscribe()
      entry = { channel, listeners }
      registry.set(topic, entry)
    }
    entry.listeners.add(onChange)
    registered = true
  }

  // Wait for any in-flight removeChannel on the same topic to finish before
  // creating a fresh channel (prevents StrictMode/route-switch race).
  const teardown = pendingTeardown.get(topic)
  if (teardown) {
    void teardown.finally(attach)
  } else {
    attach()
  }

  return () => {
    cancelled = true
    if (!registered) return
    const current = registry.get(topic)
    if (!current) return
    current.listeners.delete(onChange)
    if (current.listeners.size === 0) {
      registry.delete(topic)
      const removal = client.removeChannel(current.channel).finally(() => {
        if (pendingTeardown.get(topic) === removal) pendingTeardown.delete(topic)
      })
      pendingTeardown.set(topic, removal)
    }
  }
}

export function useRealtimeTable(
  tableName: string,
  userId: string | undefined,
  queryKeyPrefix: readonly unknown[],
): void {
  const queryClient = useQueryClient()
  const keyJson = JSON.stringify(queryKeyPrefix)

  React.useEffect(() => {
    if (!userId) return

    let timer: number | undefined
    const invalidate = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: JSON.parse(keyJson) as unknown[] })
      }, INVALIDATE_DEBOUNCE_MS)
    }

    const unsubscribe = supabase
      ? subscribeShared(`db:${tableName}:${userId}`, tableName, userId, invalidate)
      : localDb.subscribe(tableName, invalidate)

    return () => {
      window.clearTimeout(timer)
      unsubscribe()
    }
  }, [tableName, userId, keyJson, queryClient])
}
