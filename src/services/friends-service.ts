import {
  FOCUS_STATUS_STALE_MS,
  FRIEND_MESSAGES,
  FRIEND_REQUEST_DAILY_CAP,
  SQUAD_MESSAGES,
} from '@/lib/squads'
import { effectiveStreak } from '@/lib/streak'
import { supabase } from '@/lib/supabase'
import { DbError, rpc, table } from '@/services/db'
import type { SquadFocusMode } from '@/services/squad-service'
import type { AppNotification, Profile } from '@/types/models'

export type FriendRelationship = 'friend' | 'incoming' | 'outgoing'
export type FriendStatusKind = FriendRelationship | 'none'

export interface FriendEntry {
  friendshipId: string
  relationship: FriendRelationship
  handle: string
  level: number
  streak: number
  inSquad: boolean
  squadName: string | null
  isFocusing: boolean
  focusMode: SquadFocusMode | null
  avatarUrl: string | null
  avatarPreset: string | null
  createdAt: string
  respondedAt: string | null
}

export interface FriendStatusResult {
  relationship: FriendStatusKind
  friendshipId: string | null
}

export interface SendFriendRequestResult {
  friendshipId: string
  status: 'pending' | 'accepted'
}

export interface RespondFriendRequestResult {
  friendshipId: string
  friendHandle: string
  status: 'accepted' | 'declined'
}

interface FriendshipRow {
  id: string
  requester_user_id: string
  addressee_user_id: string
  status: 'pending' | 'accepted' | 'declined' | 'cancelled'
  created_at: string
  responded_at: string | null
}

interface SquadRow {
  id: string
  name: string
}

interface MemberRow {
  id: string
  squad_id: string
  user_id: string
  handle: string
  demo_streak?: number
  focus_mode?: SquadFocusMode | null
  focus_ends_at?: string | null
  focus_updated_at?: string | null
}

interface MyFriendRpcRow {
  friendship_id: string
  relationship: FriendRelationship
  handle: string
  level: number
  streak: number
  in_squad: boolean
  squad_name: string | null
  is_focusing: boolean
  focus_mode: SquadFocusMode | null
  avatar_url: string | null
  avatar_preset: string | null
  created_at: string
  responded_at: string | null
}

async function call<Row>(name: string, args: Record<string, unknown> = {}): Promise<Row[]> {
  try {
    return await rpc<Row>(name, args)
  } catch (error) {
    if (error instanceof DbError && error.code === '22023') {
      throw new Error(error.detail)
    }
    throw error
  }
}

function isLiveFocus(row: Pick<MemberRow, 'focus_mode' | 'focus_updated_at' | 'focus_ends_at'> | undefined): boolean {
  if (!row?.focus_mode || !row.focus_updated_at) return false
  const updatedMs = Date.parse(row.focus_updated_at)
  if (!Number.isFinite(updatedMs) || Date.now() - updatedMs > FOCUS_STATUS_STALE_MS) return false
  if (row.focus_ends_at && Date.parse(row.focus_ends_at) < Date.now()) return false
  return true
}

const friendshipsTable = () => table<FriendshipRow>('friendships')

function samePair(row: FriendshipRow, a: string, b: string): boolean {
  return (
    (row.requester_user_id === a && row.addressee_user_id === b) ||
    (row.requester_user_id === b && row.addressee_user_id === a)
  )
}

async function notifySquadLocal(
  recipientId: string,
  title: string,
  body: string,
  actionUrl: string,
): Promise<void> {
  const recipient = await table<Profile>('profiles').get(recipientId)
  if (!recipient || recipient.notification_prefs?.squads === false) return
  await table<AppNotification>('notifications').insert({
    user_id: recipientId,
    kind: 'squad',
    title,
    body,
    action_url: actionUrl,
    read_at: null,
    scheduled_for: null,
    sent_at: new Date().toISOString(),
  })
}

const local = {
  async list(userId: string): Promise<FriendEntry[]> {
    const [allRows, allProfiles, allMembers, allSquads] = await Promise.all([
      friendshipsTable().list({ orderBy: { column: 'created_at', ascending: false } }),
      table<Profile>('profiles').list(),
      table<MemberRow>('squad_members').list(),
      table<SquadRow>('squads').list(),
    ])

    const profileById = new Map(allProfiles.map((p) => [p.id, p]))
    const memberByUserId = new Map(allMembers.map((m) => [m.user_id, m]))
    const squadById = new Map(allSquads.map((s) => [s.id, s]))

    const order: Record<FriendRelationship, number> = { incoming: 0, friend: 1, outgoing: 2 }
    const entries: FriendEntry[] = []

    for (const row of allRows) {
      if (row.status !== 'pending' && row.status !== 'accepted') continue
      if (row.requester_user_id !== userId && row.addressee_user_id !== userId) continue

      const peerId = row.requester_user_id === userId ? row.addressee_user_id : row.requester_user_id
      const peerProfile = profileById.get(peerId)
      const peerMember = memberByUserId.get(peerId)
      const handle = peerProfile?.handle ?? peerMember?.handle ?? null
      if (!handle) continue

      const peerSquad = peerMember ? squadById.get(peerMember.squad_id) : undefined
      const shareFocus = peerProfile?.notification_prefs?.share_focus_status !== false
      const live = shareFocus && isLiveFocus(peerMember)

      const relationship: FriendRelationship =
        row.status === 'accepted'
          ? 'friend'
          : row.addressee_user_id === userId
            ? 'incoming'
            : 'outgoing'

      entries.push({
        friendshipId: row.id,
        relationship,
        handle,
        level: peerProfile?.level ?? 1,
        streak: peerMember?.demo_streak ?? effectiveStreak(peerProfile),
        inSquad: Boolean(peerSquad),
        squadName: peerSquad?.name ?? null,
        isFocusing: live,
        focusMode: live ? (peerMember?.focus_mode ?? null) : null,
        avatarUrl: peerProfile?.avatar_url ?? null,
        avatarPreset: peerProfile?.avatar_preset ?? null,
        createdAt: row.created_at,
        respondedAt: row.responded_at ?? null,
      })
    }

    return entries.sort(
      (a, b) => order[a.relationship] - order[b.relationship] || Date.parse(b.createdAt) - Date.parse(a.createdAt),
    )
  },

  async statusWith(userId: string, targetHandle: string): Promise<FriendStatusResult> {
    const clean = targetHandle.trim().toLowerCase()
    if (!clean) return { relationship: 'none', friendshipId: null }

    const allProfiles = await table<Profile>('profiles').list()
    const target = allProfiles.find((p) => p.handle?.toLowerCase() === clean)
    if (!target || target.id === userId) return { relationship: 'none', friendshipId: null }

    const allRows = await friendshipsTable().list()
    const match = allRows.find(
      (row) => (row.status === 'pending' || row.status === 'accepted') && samePair(row, userId, target.id),
    )
    if (!match) return { relationship: 'none', friendshipId: null }

    const relationship: FriendRelationship =
      match.status === 'accepted'
        ? 'friend'
        : match.addressee_user_id === userId
          ? 'incoming'
          : 'outgoing'

    return { relationship, friendshipId: match.id }
  },

  async sendRequest(userId: string, targetHandle: string): Promise<SendFriendRequestResult> {
    const [allProfiles, allMembers, allRows] = await Promise.all([
      table<Profile>('profiles').list(),
      table<MemberRow>('squad_members').list(),
      friendshipsTable().list(),
    ])

    const me = allProfiles.find((p) => p.id === userId)
    const myMember = allMembers.find((m) => m.user_id === userId)
    const myHandle = me?.handle ?? myMember?.handle ?? null
    if (!myHandle) throw new Error(FRIEND_MESSAGES.claimHandleFirst)

    const dayMs = 24 * 60 * 60 * 1000
    const now = Date.now()
    const sentLastDay = allRows.filter(
      (r) => r.requester_user_id === userId && now - Date.parse(r.created_at) < dayMs,
    ).length
    if (sentLastDay >= FRIEND_REQUEST_DAILY_CAP) throw new Error(FRIEND_MESSAGES.dailyCap)

    const clean = targetHandle.trim().replace(/^@/, '').toLowerCase()
    const target = allProfiles.find((p) => p.handle?.toLowerCase() === clean)
    if (!target || !target.handle) throw new Error(SQUAD_MESSAGES.noUserWithHandle)
    if (target.id === userId) throw new Error(FRIEND_MESSAGES.addSelf)

    const existing = allRows.find(
      (row) => (row.status === 'pending' || row.status === 'accepted') && samePair(row, userId, target.id),
    )
    if (existing) {
      if (existing.status === 'accepted') throw new Error(FRIEND_MESSAGES.alreadyFriends(target.handle))
      if (existing.requester_user_id === userId) {
        throw new Error(FRIEND_MESSAGES.alreadyPending(target.handle))
      }

      // Mutual request: auto-accept immediately and notify requester.
      await friendshipsTable().update(existing.id, {
        status: 'accepted',
        responded_at: new Date().toISOString(),
      })
      await notifySquadLocal(
        target.id,
        `@${myHandle} accepted your friend request`,
        'You are now friends. Open your profile to see your friends list.',
        '/app/profile',
      )
      return { friendshipId: existing.id, status: 'accepted' }
    }

    const inserted = await friendshipsTable().insert({
      requester_user_id: userId,
      addressee_user_id: target.id,
      status: 'pending',
      responded_at: null,
    })

    await notifySquadLocal(
      target.id,
      `@${myHandle} sent you a friend request`,
      'Open your profile or notifications to accept or decline.',
      '/app/profile',
    )

    return { friendshipId: inserted.id, status: 'pending' }
  },

  async respondRequest(
    userId: string,
    friendshipId: string,
    action: 'accept' | 'decline',
  ): Promise<RespondFriendRequestResult> {
    const row = await friendshipsTable().get(friendshipId)
    if (!row || row.addressee_user_id !== userId || row.status !== 'pending') {
      throw new Error(FRIEND_MESSAGES.requestNotFound)
    }

    const [allProfiles, allMembers] = await Promise.all([
      table<Profile>('profiles').list(),
      table<MemberRow>('squad_members').list(),
    ])
    const requesterProfile = allProfiles.find((p) => p.id === row.requester_user_id)
    const requesterMember = allMembers.find((m) => m.user_id === row.requester_user_id)
    const friendHandle = requesterProfile?.handle ?? requesterMember?.handle ?? 'student'

    const nowIso = new Date().toISOString()
    if (action === 'decline') {
      await friendshipsTable().update(row.id, { status: 'declined', responded_at: nowIso })
      return { friendshipId: row.id, friendHandle, status: 'declined' }
    }

    const myProfile = allProfiles.find((p) => p.id === userId)
    const myMember = allMembers.find((m) => m.user_id === userId)
    const myHandle = myProfile?.handle ?? myMember?.handle ?? 'A student'

    await friendshipsTable().update(row.id, { status: 'accepted', responded_at: nowIso })
    await notifySquadLocal(
      row.requester_user_id,
      `@${myHandle} accepted your friend request`,
      'You are now friends. Open your profile to see your friends list.',
      '/app/profile',
    )

    return { friendshipId: row.id, friendHandle, status: 'accepted' }
  },

  async cancelRequest(userId: string, friendshipId: string): Promise<void> {
    const row = await friendshipsTable().get(friendshipId)
    if (!row || row.requester_user_id !== userId || row.status !== 'pending') {
      throw new Error(FRIEND_MESSAGES.requestNotFound)
    }
    await friendshipsTable().update(row.id, {
      status: 'cancelled',
      responded_at: new Date().toISOString(),
    })
  },

  async removeFriend(userId: string, friendshipId: string): Promise<void> {
    const row = await friendshipsTable().get(friendshipId)
    if (
      !row ||
      row.status !== 'accepted' ||
      (row.requester_user_id !== userId && row.addressee_user_id !== userId)
    ) {
      throw new Error(FRIEND_MESSAGES.friendNotFound)
    }
    await friendshipsTable().remove(row.id)
  },
}

export const friendsService = {
  async list(userId: string): Promise<FriendEntry[]> {
    if (!supabase) return local.list(userId)
    const rows = await call<MyFriendRpcRow>('my_friends')
    return rows.map((row) => ({
      friendshipId: row.friendship_id,
      relationship: row.relationship,
      handle: row.handle,
      level: row.level ?? 1,
      streak: row.streak ?? 0,
      inSquad: Boolean(row.in_squad),
      squadName: row.squad_name ?? null,
      isFocusing: Boolean(row.is_focusing),
      focusMode: row.focus_mode ?? null,
      avatarUrl: row.avatar_url ?? null,
      avatarPreset: row.avatar_preset ?? null,
      createdAt: row.created_at,
      respondedAt: row.responded_at ?? null,
    }))
  },

  async statusWith(userId: string, targetHandle: string): Promise<FriendStatusResult> {
    if (!supabase) return local.statusWith(userId, targetHandle)
    const [row] = await call<{ relationship: FriendStatusKind; friendship_id: string | null }>(
      'friend_status_with',
      { p_target_handle: targetHandle },
    )
    return row
      ? { relationship: row.relationship, friendshipId: row.friendship_id }
      : { relationship: 'none', friendshipId: null }
  },

  async sendRequest(userId: string, targetHandle: string): Promise<SendFriendRequestResult> {
    const clean = targetHandle.trim().replace(/^@/, '')
    if (!supabase) return local.sendRequest(userId, clean)
    const [row] = await call<{ friendship_id: string; status: 'pending' | 'accepted' }>(
      'send_friend_request',
      { p_target_handle: clean },
    )
    if (!row) throw new Error('send_friend_request returned nothing')
    return { friendshipId: row.friendship_id, status: row.status }
  },

  async respondRequest(
    userId: string,
    friendshipId: string,
    action: 'accept' | 'decline',
  ): Promise<RespondFriendRequestResult> {
    if (!supabase) return local.respondRequest(userId, friendshipId, action)
    const [row] = await call<{
      friendship_id: string
      friend_handle: string
      status: 'accepted' | 'declined'
    }>('respond_friend_request', {
      p_friendship_id: friendshipId,
      p_action: action,
    })
    if (!row) throw new Error('respond_friend_request returned nothing')
    return {
      friendshipId: row.friendship_id,
      friendHandle: row.friend_handle,
      status: row.status,
    }
  },

  async cancelRequest(userId: string, friendshipId: string): Promise<void> {
    if (!supabase) return local.cancelRequest(userId, friendshipId)
    await call('cancel_friend_request', { p_friendship_id: friendshipId })
  },

  async removeFriend(userId: string, friendshipId: string): Promise<void> {
    if (!supabase) return local.removeFriend(userId, friendshipId)
    await call('remove_friend', { p_friendship_id: friendshipId })
  },
}
