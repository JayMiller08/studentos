// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FRIEND_MESSAGES, SQUAD_MESSAGES } from '@/lib/squads'

const user = (n: string) => `00000000-0000-4000-8000-00000000000${n}`
const A = user('a')
const B = user('b')
const C = user('c')

beforeEach(() => {
  localStorage.clear()
  vi.resetModules()
})

async function demo() {
  vi.doMock('@/lib/supabase', () => ({ supabase: null, isSupabaseConfigured: false }))
  const { friendsService } = await import('@/services/friends-service')
  const { localDb } = await import('@/lib/local-db')
  for (const [id, handle] of [
    [A, 'ayanda'],
    [B, 'bongani'],
    [C, 'chloe'],
  ] as const) {
    localDb.insert('profiles', {
      id,
      email: `${handle}@example.com`,
      full_name: `Secret ${handle}`,
      handle,
      xp: 100,
      level: 2,
      current_streak: 4,
      longest_streak: 6,
      last_active_date: null,
      streak_freezes: 1,
      notification_prefs: {
        habits: true,
        study_reminders: true,
        streaks: true,
        squads: true,
        share_focus_status: true,
        email_digest: false,
        push_enabled: false,
      },
    })
  }
  return { friendsService, localDb }
}

describe('friendsService (demo mode)', () => {
  it('supports request -> accept flow, notifies both sides, and keeps lists strictly private to each user', async () => {
    const { friendsService, localDb } = await demo()

    const sent = await friendsService.sendRequest(A, '@bongani')
    expect(sent.status).toBe('pending')

    // Target receives a friend request notification
    const notifsForB = localDb.list<{ id: string; created_at: string; updated_at: string; title: string; action_url: string }>(
      'notifications',
      { filters: [{ column: 'user_id', op: 'eq', value: B }] },
    )
    expect(notifsForB).toHaveLength(1)
    expect(notifsForB[0]?.title).toContain('@ayanda sent you a friend request')
    expect(notifsForB[0]?.action_url).toBe('/app/profile')

    // Status checks for each side and an uninvolved third user C
    expect(await friendsService.statusWith(A, 'bongani')).toMatchObject({ relationship: 'outgoing' })
    expect(await friendsService.statusWith(B, 'ayanda')).toMatchObject({ relationship: 'incoming' })
    expect(await friendsService.list(C)).toEqual([])

    // Duplicate & self requests are rejected
    await expect(friendsService.sendRequest(A, 'bongani')).rejects.toThrow(
      FRIEND_MESSAGES.alreadyPending('bongani'),
    )
    await expect(friendsService.sendRequest(A, 'ayanda')).rejects.toThrow(FRIEND_MESSAGES.addSelf)
    await expect(friendsService.sendRequest(A, 'nobody_here')).rejects.toThrow(
      SQUAD_MESSAGES.noUserWithHandle,
    )

    // Accept notifies requester A and connects both users as friends
    const accepted = await friendsService.respondRequest(B, sent.friendshipId, 'accept')
    expect(accepted).toMatchObject({ status: 'accepted', friendHandle: 'ayanda' })

    const notifsForA = localDb.list<{ id: string; created_at: string; updated_at: string; title: string; action_url: string }>(
      'notifications',
      { filters: [{ column: 'user_id', op: 'eq', value: A }] },
    )
    expect(notifsForA).toHaveLength(1)
    expect(notifsForA[0]?.title).toContain('@bongani accepted your friend request')
    expect(notifsForA[0]?.action_url).toBe('/app/profile')

    const listA = await friendsService.list(A)
    expect(listA).toHaveLength(1)
    expect(listA[0]).toMatchObject({ relationship: 'friend', handle: 'bongani' })
    expect(listA[0]).not.toHaveProperty('email')
    expect(listA[0]).not.toHaveProperty('full_name')

    // C still sees zero friends (strictly private)
    expect(await friendsService.list(C)).toEqual([])

    // Remove friend cleans up for both
    await friendsService.removeFriend(A, sent.friendshipId)
    expect(await friendsService.list(A)).toEqual([])
    expect(await friendsService.list(B)).toEqual([])
  })

  it('auto-accepts mutual friend requests and notifies the original requester', async () => {
    const { friendsService, localDb } = await demo()
    await friendsService.sendRequest(A, 'bongani')
    const mutual = await friendsService.sendRequest(B, 'ayanda')
    expect(mutual.status).toBe('accepted')

    const notifsForA = localDb.list<{ id: string; created_at: string; updated_at: string; title: string }>(
      'notifications',
      { filters: [{ column: 'user_id', op: 'eq', value: A }] },
    )
    expect(notifsForA).toHaveLength(1)
    expect(notifsForA[0]?.title).toContain('@bongani accepted your friend request')
  })

  it('supports declining and cancelling pending requests', async () => {
    const { friendsService } = await demo()
    const reqB = await friendsService.sendRequest(A, 'bongani')
    await friendsService.respondRequest(B, reqB.friendshipId, 'decline')
    expect(await friendsService.list(A)).toEqual([])

    const reqC = await friendsService.sendRequest(A, 'chloe')
    await friendsService.cancelRequest(A, reqC.friendshipId)
    expect(await friendsService.list(C)).toEqual([])
  })
})

describe('friendsService (Supabase RPC delegation)', () => {
  it('delegates all friend operations to the expected RPCs', async () => {
    const calls: Array<{ name: string; args: unknown }> = []
    const client = {
      rpc: async (name: string, args: unknown) => {
        calls.push({ name, args })
        if (name === 'my_friends') return { data: [], error: null }
        if (name === 'friend_status_with') {
          return { data: [{ relationship: 'friend', friendship_id: 'f1' }], error: null }
        }
        if (name === 'send_friend_request') {
          return { data: [{ friendship_id: 'f2', status: 'pending' }], error: null }
        }
        if (name === 'respond_friend_request') {
          return { data: [{ friendship_id: 'f2', friend_handle: 'bongani', status: 'accepted' }], error: null }
        }
        return { data: [], error: null }
      },
    }
    vi.doMock('@/lib/supabase', () => ({ supabase: client, isSupabaseConfigured: true }))
    const { friendsService } = await import('@/services/friends-service')

    expect(await friendsService.list(A)).toEqual([])
    expect(await friendsService.statusWith(A, 'bongani')).toEqual({
      relationship: 'friend',
      friendshipId: 'f1',
    })
    expect(await friendsService.sendRequest(A, '@bongani')).toEqual({
      friendshipId: 'f2',
      status: 'pending',
    })
    expect(await friendsService.respondRequest(B, 'f2', 'accept')).toEqual({
      friendshipId: 'f2',
      friendHandle: 'bongani',
      status: 'accepted',
    })
    await friendsService.cancelRequest(A, 'f2')
    await friendsService.removeFriend(A, 'f2')

    expect(calls.map((c) => c.name)).toEqual([
      'my_friends',
      'friend_status_with',
      'send_friend_request',
      'respond_friend_request',
      'cancel_friend_request',
      'remove_friend',
    ])
  })
})
