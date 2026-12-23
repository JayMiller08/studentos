import {
  FOCUS_STATUS_STALE_MS,
  handleProblem,
  INVITE_DAILY_CAP,
  JOIN_FAILURES_PER_HOUR,
  nameProblem,
  normalizeCode,
  NUDGE_DAILY_CAP,
  NUDGE_TARGET_COOLDOWN_HOURS,
  randomCode,
  SQUAD_MAX,
  SQUAD_MESSAGES,
  SQUAD_NUDGE_META,
  type SquadNudgeKind,
  studyWeek,
  tidyName,
} from '@/lib/squads'
import { effectiveStreak } from '@/lib/streak'
import { supabase } from '@/lib/supabase'
import { byUser, DbError, rpc, SQUAD_FULL, table } from '@/services/db'
import type { AppNotification, Profile, XpLedgerEntry } from '@/types/models'

/**
 * Squads — handle-only accountability groups with weekly XP, streaks,
 * optional live co-focus status, and rate-limited template nudges.
 */

export type SquadRole = 'owner' | 'member'
export type SquadFocusMode = 'pomodoro' | 'deep_work'

export interface MySquad {
  id: string
  name: string
  joinCode: string
  role: SquadRole
  handle: string
  memberCount: number
}

export interface SquadStanding {
  handle: string
  isMe: boolean
  role: SquadRole
  weeklyXp: number
  streak: number
  focusMode: SquadFocusMode | null
  focusStartedAt: string | null
  focusEndsAt: string | null
  isFocusing: boolean
}

export interface SquadNudge {
  id: string
  senderHandle: string
  recipientHandle: string
  kind: SquadNudgeKind
  createdAt: string
  isFromMe: boolean
  isForMe: boolean
}

export interface FocusStatusInput {
  mode: SquadFocusMode
  startedAt: string
  endsAt?: string | null
}

export interface PublicProfilePreview {
  handle: string
  level: number
  streak: number
  inSquad: boolean
  squadName: string | null
  isMe: boolean
}

export interface SquadInvitePreview {
  squadName: string
  memberCount: number
  maxMembers: number
  isFull: boolean
  inviterHandle: string | null
  inviterLevel: number
  inviterStreak: number
}

export type SquadInvitationDirection = 'incoming' | 'outgoing'

export interface SquadInvitation {
  id: string
  direction: SquadInvitationDirection
  squadName: string
  inviterHandle: string
  inviteeHandle: string
  memberCount: number
  isFull: boolean
  createdAt: string
}

interface SquadRow {
  id: string
  name: string
  join_code: string
  created_by: string | null
}

interface MemberRow {
  id: string
  squad_id: string
  user_id: string
  handle: string
  role: SquadRole
  joined_at: string
  demo_weekly_xp?: number
  demo_streak?: number
  focus_mode?: SquadFocusMode | null
  focus_started_at?: string | null
  focus_ends_at?: string | null
  focus_updated_at?: string | null
}

interface NudgeRow {
  id: string
  squad_id: string
  sender_user_id: string
  sender_handle: string
  recipient_user_id: string
  recipient_handle: string
  kind: SquadNudgeKind
  created_at: string
}

interface MySquadRow {
  squad_id: string
  name: string
  join_code: string
  role: SquadRole
  handle: string
  member_count: number
}

interface BoardRow {
  handle: string
  is_me: boolean
  role: SquadRole
  weekly_xp: number
  streak: number
  focus_mode: SquadFocusMode | null
  focus_started_at: string | null
  focus_ends_at: string | null
  is_focusing: boolean
}

interface ActivityFeedRow {
  id: string
  sender_handle: string
  recipient_handle: string
  kind: SquadNudgeKind
  created_at: string
  is_from_me: boolean
  is_for_me: boolean
}

interface InvitationRow {
  id: string
  squad_id: string
  inviter_user_id: string
  inviter_handle: string
  invitee_user_id: string
  invitee_handle: string
  status: 'pending' | 'accepted' | 'declined' | 'cancelled'
  created_at: string
  responded_at: string | null
}

interface PublicProfileRow {
  handle: string
  level: number
  streak: number
  in_squad: boolean
  squad_name: string | null
  is_me: boolean
}

interface InvitePreviewRow {
  squad_name: string
  member_count: number
  max_members: number
  is_full: boolean
  inviter_handle: string | null
  inviter_level: number
  inviter_streak: number
}

interface MyInvitationRow {
  id: string
  direction: SquadInvitationDirection
  squad_name: string
  inviter_handle: string
  invitee_handle: string
  member_count: number
  is_full: boolean
  created_at: string
}

async function call<Row>(name: string, args: Record<string, unknown> = {}): Promise<Row[]> {
  try {
    return await rpc<Row>(name, args)
  } catch (error) {
    if (error instanceof DbError && (error.code === '22023' || error.code === SQUAD_FULL)) {
      throw new Error(error.detail)
    }
    throw error
  }
}

function byStanding(a: SquadStanding, b: SquadStanding): number {
  return b.weeklyXp - a.weeklyXp || a.handle.toLowerCase().localeCompare(b.handle.toLowerCase())
}

function isLiveFocus(row: Pick<MemberRow, 'focus_mode' | 'focus_updated_at' | 'focus_ends_at'>): boolean {
  if (!row.focus_mode || !row.focus_updated_at) return false
  const updatedMs = Date.parse(row.focus_updated_at)
  if (!Number.isFinite(updatedMs) || Date.now() - updatedMs > FOCUS_STATUS_STALE_MS) return false
  if (row.focus_ends_at && Date.parse(row.focus_ends_at) < Date.now()) return false
  return true
}

// ── Demo mode ───────────────────────────────────────────────────────────────

const squads = () => table<SquadRow>('squads')
const members = () => table<MemberRow>('squad_members')
const failures = () => table<{ id: string; user_id: string; at: string }>('squad_join_failures')
const nudges = () => table<NudgeRow>('squad_nudges')
const invitationsTable = () => table<InvitationRow>('squad_invitations')

async function membershipOf(userId: string): Promise<MemberRow | null> {
  const [row] = await members().list({ filters: byUser(userId) })
  return row ?? null
}

async function membersOf(squadId: string): Promise<MemberRow[]> {
  return members().list({
    filters: [{ column: 'squad_id', op: 'eq', value: squadId }],
    orderBy: { column: 'joined_at', ascending: true },
  })
}

async function freshCode(): Promise<string> {
  for (;;) {
    const code = randomCode()
    if ((await squads().count([{ column: 'join_code', op: 'eq', value: code }])) === 0) return code
  }
}

async function settleAfterLeave(squadId: string): Promise<void> {
  const left = await membersOf(squadId)
  if (left.length === 0) {
    await squads().remove(squadId)
    return
  }
  if (!left.some((member) => member.role === 'owner')) {
    await members().update(left[0]!.id, { role: 'owner' })
  }
}

async function ownedSquad(userId: string): Promise<MemberRow> {
  const membership = await membershipOf(userId)
  if (!membership) throw new Error(SQUAD_MESSAGES.notInSquad)
  if (membership.role !== 'owner') throw new Error(SQUAD_MESSAGES.ownerOnly)
  return membership
}

async function standingOf(row: MemberRow, userId: string): Promise<SquadStanding> {
  const week = studyWeek()
  const live = isLiveFocus(row)
  const base = {
    handle: row.handle,
    isMe: row.user_id === userId,
    role: row.role,
    focusMode: live ? (row.focus_mode ?? null) : null,
    focusStartedAt: live ? (row.focus_started_at ?? null) : null,
    focusEndsAt: live ? (row.focus_ends_at ?? null) : null,
    isFocusing: live,
  }
  if (row.demo_weekly_xp !== undefined) {
    return {
      ...base,
      weeklyXp: row.demo_weekly_xp,
      streak: row.demo_streak ?? 0,
    }
  }
  const [ledger, profile] = await Promise.all([
    table<XpLedgerEntry>('xp_ledger').list({ filters: byUser(row.user_id) }),
    table<Profile>('profiles').get(row.user_id),
  ])
  const from = week.start.getTime()
  const to = week.end.getTime()
  return {
    ...base,
    weeklyXp: ledger
      .filter((entry) => {
        const at = Date.parse(entry.created_at)
        return at >= from && at < to
      })
      .reduce((sum, entry) => sum + entry.amount, 0),
    streak: effectiveStreak(profile),
  }
}

const local = {
  async mine(userId: string): Promise<MySquad | null> {
    const membership = await membershipOf(userId)
    if (!membership) return null
    const squad = await squads().get(membership.squad_id)
    if (!squad) return null
    return {
      id: squad.id,
      name: squad.name,
      joinCode: squad.join_code,
      role: membership.role,
      handle: membership.handle,
      memberCount: (await membersOf(squad.id)).length,
    }
  },

  async board(userId: string): Promise<SquadStanding[]> {
    const membership = await membershipOf(userId)
    if (!membership) return []
    const rows = await membersOf(membership.squad_id)
    return (await Promise.all(rows.map((row) => standingOf(row, userId)))).sort(byStanding)
  },

  async create(userId: string, name: string, handle: string): Promise<{ squadId: string; joinCode: string }> {
    if (await membershipOf(userId)) throw new Error(SQUAD_MESSAGES.alreadyInToStart)
    const problem = nameProblem(name) ?? handleProblem(handle)
    if (problem) throw new Error(problem)
    const squad = await squads().insert({ name: tidyName(name), join_code: await freshCode(), created_by: userId })
    await members().insert({
      squad_id: squad.id,
      user_id: userId,
      handle: handle.trim(),
      role: 'owner',
      joined_at: new Date().toISOString(),
    })
    return { squadId: squad.id, joinCode: squad.join_code }
  },

  async join(userId: string, code: string, handle: string): Promise<{ squadId: string; name: string }> {
    const hourAgo = Date.now() - 60 * 60 * 1000
    const misses = (await failures().list({ filters: byUser(userId) })).filter((row) => Date.parse(row.at) > hourAgo)
    if (misses.length >= JOIN_FAILURES_PER_HOUR) throw new Error(SQUAD_MESSAGES.tooManyWrong)
    if (await membershipOf(userId)) throw new Error(SQUAD_MESSAGES.alreadyInToJoin)
    const problem = handleProblem(handle)
    if (problem) throw new Error(problem)

    const [squad] = await squads().list({ filters: [{ column: 'join_code', op: 'eq', value: normalizeCode(code) }] })
    if (!squad) {
      await failures().insert({ user_id: userId, at: new Date().toISOString() })
      throw new Error(SQUAD_MESSAGES.wrongCode)
    }
    const current = await membersOf(squad.id)
    const wanted = handle.trim()
    if (current.some((member) => member.handle.toLowerCase() === wanted.toLowerCase())) {
      throw new Error(SQUAD_MESSAGES.handleTaken(wanted))
    }
    if (current.length >= SQUAD_MAX) throw new Error(SQUAD_MESSAGES.full)
    await members().insert({
      squad_id: squad.id,
      user_id: userId,
      handle: wanted,
      role: 'member',
      joined_at: new Date().toISOString(),
    })
    return { squadId: squad.id, name: squad.name }
  },

  async leave(userId: string): Promise<void> {
    const membership = await membershipOf(userId)
    if (!membership) throw new Error(SQUAD_MESSAGES.notInSquad)
    await members().remove(membership.id)
    await settleAfterLeave(membership.squad_id)
  },

  async remove(userId: string, handle: string): Promise<void> {
    const owner = await ownedSquad(userId)
    const target = (await membersOf(owner.squad_id)).find(
      (member) => member.handle.toLowerCase() === handle.trim().toLowerCase(),
    )
    if (!target) throw new Error(SQUAD_MESSAGES.noSuchHandle)
    if (target.user_id === userId) throw new Error(SQUAD_MESSAGES.removeSelf)
    await members().remove(target.id)
    await settleAfterLeave(owner.squad_id)
  },

  async rename(userId: string, name: string): Promise<string> {
    const owner = await ownedSquad(userId)
    const problem = nameProblem(name)
    if (problem) throw new Error(problem)
    const tidy = tidyName(name)
    await squads().update(owner.squad_id, { name: tidy })
    return tidy
  },

  async newCode(userId: string): Promise<string> {
    const owner = await ownedSquad(userId)
    const code = await freshCode()
    await squads().update(owner.squad_id, { join_code: code })
    return code
  },

  async setFocusStatus(userId: string, status: FocusStatusInput | null): Promise<void> {
    const membership = await membershipOf(userId)
    if (!membership) return
    await members().update(membership.id, {
      focus_mode: status?.mode ?? null,
      focus_started_at: status?.startedAt ?? null,
      focus_ends_at: status?.endsAt ?? null,
      focus_updated_at: status ? new Date().toISOString() : null,
    })
  },

  async sendNudge(userId: string, targetHandle: string, kind: SquadNudgeKind): Promise<SquadNudge> {
    if (!(kind in SQUAD_NUDGE_META)) throw new Error(SQUAD_MESSAGES.invalidNudge)
    const me = await membershipOf(userId)
    if (!me) throw new Error(SQUAD_MESSAGES.notInSquad)
    const squadMembers = await membersOf(me.squad_id)
    const target = squadMembers.find(
      (member) => member.handle.toLowerCase() === targetHandle.trim().toLowerCase(),
    )
    if (!target) throw new Error(SQUAD_MESSAGES.noSuchHandle)
    if (target.user_id === userId) throw new Error(SQUAD_MESSAGES.nudgeSelf)

    const existing = await nudges().list({
      filters: [{ column: 'squad_id', op: 'eq', value: me.squad_id }],
    })
    const now = Date.now()
    const cooldownMs = NUDGE_TARGET_COOLDOWN_HOURS * 60 * 60 * 1000
    const dayMs = 24 * 60 * 60 * 1000

    const recentToTarget = existing.some(
      (row) =>
        row.sender_user_id === userId &&
        row.recipient_user_id === target.user_id &&
        now - Date.parse(row.created_at) < cooldownMs,
    )
    if (recentToTarget) throw new Error(SQUAD_MESSAGES.nudgeCooldown)

    const sentLastDay = existing.filter(
      (row) => row.sender_user_id === userId && now - Date.parse(row.created_at) < dayMs,
    ).length
    if (sentLastDay >= NUDGE_DAILY_CAP) throw new Error(SQUAD_MESSAGES.nudgeDailyCap)

    const inserted = await nudges().insert({
      squad_id: me.squad_id,
      sender_user_id: userId,
      sender_handle: me.handle,
      recipient_user_id: target.user_id,
      recipient_handle: target.handle,
      kind,
    })

    // In demo mode, push a notification when sending to ourselves would happen; skip fake peer IDs.
    if (target.user_id === userId) {
      const meta = SQUAD_NUDGE_META[kind]
      await table<AppNotification>('notifications').insert({
        user_id: target.user_id,
        kind: 'squad',
        title: meta.title(me.handle),
        body: meta.body,
        action_url: '/app/squad',
        read_at: null,
        scheduled_for: null,
        sent_at: new Date().toISOString(),
      })
    }

    return {
      id: inserted.id,
      senderHandle: inserted.sender_handle,
      recipientHandle: inserted.recipient_handle,
      kind: inserted.kind,
      createdAt: inserted.created_at,
      isFromMe: true,
      isForMe: false,
    }
  },

  async activityFeed(userId: string, limit = 15): Promise<SquadNudge[]> {
    const me = await membershipOf(userId)
    if (!me) return []
    const rows = await nudges().list({
      filters: [{ column: 'squad_id', op: 'eq', value: me.squad_id }],
      orderBy: { column: 'created_at', ascending: false },
      limit,
    })
    return rows.map((row) => ({
      id: row.id,
      senderHandle: row.sender_handle,
      recipientHandle: row.recipient_handle,
      kind: row.kind,
      createdAt: row.created_at,
      isFromMe: row.sender_user_id === userId,
      isForMe: row.recipient_user_id === userId,
    }))
  },

  async publicProfile(handle: string, viewerUserId?: string | null): Promise<PublicProfilePreview | null> {
    const clean = handle.trim().toLowerCase()
    if (!clean) return null
    const profiles = await table<Profile>('profiles').list()
    const target = profiles.find((p) => p.handle?.toLowerCase() === clean)
    if (!target || !target.handle) return null

    const membership = await membershipOf(target.id)
    const squad = membership ? await squads().get(membership.squad_id) : null
    return {
      handle: target.handle,
      level: target.level,
      streak: effectiveStreak(target),
      inSquad: Boolean(squad),
      squadName: squad?.name ?? null,
      isMe: Boolean(viewerUserId && target.id === viewerUserId),
    }
  },

  async previewInvite(code: string, inviterHandle?: string | null): Promise<SquadInvitePreview | null> {
    const normalized = normalizeCode(code)
    if (normalized.length !== 8) return null
    const [squad] = await squads().list({ filters: [{ column: 'join_code', op: 'eq', value: normalized }] })
    if (!squad) return null

    const squadMembers = await membersOf(squad.id)
    const wanted = inviterHandle?.trim().toLowerCase()
    const inviter =
      (wanted ? squadMembers.find((m) => m.handle.toLowerCase() === wanted) : undefined) ??
      squadMembers.find((m) => m.role === 'owner') ??
      squadMembers[0]

    const inviterProfile = inviter ? await table<Profile>('profiles').get(inviter.user_id) : null
    return {
      squadName: squad.name,
      memberCount: squadMembers.length,
      maxMembers: SQUAD_MAX,
      isFull: squadMembers.length >= SQUAD_MAX,
      inviterHandle: inviter?.handle ?? null,
      inviterLevel: inviterProfile?.level ?? 1,
      inviterStreak: inviter?.demo_streak ?? effectiveStreak(inviterProfile),
    }
  },

  async sendInvite(userId: string, targetHandle: string): Promise<SquadInvitation> {
    const me = await membershipOf(userId)
    if (!me) throw new Error(SQUAD_MESSAGES.notInSquad)

    const allInvites = await invitationsTable().list()
    const dayMs = 24 * 60 * 60 * 1000
    const now = Date.now()
    const sentLastDay = allInvites.filter(
      (i) => i.inviter_user_id === userId && now - Date.parse(i.created_at) < dayMs,
    ).length
    if (sentLastDay >= INVITE_DAILY_CAP) throw new Error(SQUAD_MESSAGES.inviteDailyCap)

    const squad = await squads().get(me.squad_id)
    if (!squad) throw new Error(SQUAD_MESSAGES.notInSquad)

    const squadMembers = await membersOf(squad.id)
    if (squadMembers.length >= SQUAD_MAX) throw new Error(SQUAD_MESSAGES.full)

    const clean = targetHandle.trim().toLowerCase()
    const profiles = await table<Profile>('profiles').list()
    const target = profiles.find((p) => p.handle?.toLowerCase() === clean)
    if (!target || !target.handle) throw new Error(SQUAD_MESSAGES.noUserWithHandle)

    if (target.id === userId) throw new Error(SQUAD_MESSAGES.inviteSelf)
    if (await membershipOf(target.id)) throw new Error(SQUAD_MESSAGES.inviteAlreadyInSquad)

    const alreadyPending = allInvites.some(
      (i) => i.squad_id === squad.id && i.invitee_user_id === target.id && i.status === 'pending',
    )
    if (alreadyPending) throw new Error(SQUAD_MESSAGES.inviteAlreadyPending(target.handle))

    const inserted = await invitationsTable().insert({
      squad_id: squad.id,
      inviter_user_id: userId,
      inviter_handle: me.handle,
      invitee_user_id: target.id,
      invitee_handle: target.handle,
      status: 'pending',
      responded_at: null,
    })

    return {
      id: inserted.id,
      direction: 'outgoing',
      squadName: squad.name,
      inviterHandle: me.handle,
      inviteeHandle: target.handle,
      memberCount: squadMembers.length,
      isFull: squadMembers.length >= SQUAD_MAX,
      createdAt: inserted.created_at,
    }
  },

  async invitations(userId: string): Promise<SquadInvitation[]> {
    const me = await membershipOf(userId)
    const rows = await invitationsTable().list({
      filters: [{ column: 'status', op: 'eq', value: 'pending' }],
      orderBy: { column: 'created_at', ascending: false },
    })

    const relevant = rows.filter(
      (row) => row.invitee_user_id === userId || (me && row.squad_id === me.squad_id),
    )

    const results: SquadInvitation[] = []
    for (const row of relevant) {
      const squad = await squads().get(row.squad_id)
      if (!squad) continue
      const count = (await membersOf(row.squad_id)).length
      if (row.invitee_user_id === userId) {
        results.push({
          id: row.id,
          direction: 'incoming',
          squadName: squad.name,
          inviterHandle: row.inviter_handle,
          inviteeHandle: row.invitee_handle,
          memberCount: count,
          isFull: count >= SQUAD_MAX,
          createdAt: row.created_at,
        })
      }
      if (me && row.squad_id === me.squad_id) {
        results.push({
          id: row.id,
          direction: 'outgoing',
          squadName: squad.name,
          inviterHandle: row.inviter_handle,
          inviteeHandle: row.invitee_handle,
          memberCount: count,
          isFull: count >= SQUAD_MAX,
          createdAt: row.created_at,
        })
      }
    }
    return results
  },

  async respondInvite(
    userId: string,
    inviteId: string,
    action: 'accept' | 'decline',
    handle?: string,
  ): Promise<{ squadId: string; name: string } | null> {
    const invite = await invitationsTable().get(inviteId)
    if (!invite || invite.invitee_user_id !== userId || invite.status !== 'pending') {
      throw new Error(SQUAD_MESSAGES.inviteNotFound)
    }

    if (action === 'decline') {
      await invitationsTable().update(invite.id, {
        status: 'declined',
        responded_at: new Date().toISOString(),
      })
      return null
    }

    if (await membershipOf(userId)) throw new Error(SQUAD_MESSAGES.alreadyInToJoin)
    const squad = await squads().get(invite.squad_id)
    if (!squad) throw new Error(SQUAD_MESSAGES.inviteNotFound)

    const current = await membersOf(squad.id)
    if (current.length >= SQUAD_MAX) throw new Error(SQUAD_MESSAGES.full)

    const myProfile = await table<Profile>('profiles').get(userId)
    const wanted = (handle?.trim() || myProfile?.handle || '').trim()
    const problem = handleProblem(wanted)
    if (problem) throw new Error(problem)

    if (current.some((member) => member.handle.toLowerCase() === wanted.toLowerCase())) {
      throw new Error(SQUAD_MESSAGES.handleTaken(wanted))
    }

    await members().insert({
      squad_id: squad.id,
      user_id: userId,
      handle: wanted,
      role: 'member',
      joined_at: new Date().toISOString(),
    })

    const nowIso = new Date().toISOString()
    await invitationsTable().update(invite.id, { status: 'accepted', responded_at: nowIso })

    const otherPending = await invitationsTable().list({
      filters: [
        { column: 'invitee_user_id', op: 'eq', value: userId },
        { column: 'status', op: 'eq', value: 'pending' },
      ],
    })
    for (const other of otherPending) {
      if (other.id !== invite.id) {
        await invitationsTable().update(other.id, { status: 'declined', responded_at: nowIso })
      }
    }

    return { squadId: squad.id, name: squad.name }
  },

  async cancelInvite(userId: string, inviteId: string): Promise<void> {
    const invite = await invitationsTable().get(inviteId)
    if (!invite || invite.status !== 'pending') {
      throw new Error(SQUAD_MESSAGES.inviteNotFound)
    }

    const me = await membershipOf(userId)
    const isOwner = Boolean(me && me.squad_id === invite.squad_id && me.role === 'owner')
    if (invite.inviter_user_id !== userId && !isOwner) {
      throw new Error(SQUAD_MESSAGES.ownerOnly)
    }

    await invitationsTable().update(invite.id, {
      status: 'cancelled',
      responded_at: new Date().toISOString(),
    })
  },
}

// ── Public service ──────────────────────────────────────────────────────────

export const squadService = {
  async mine(userId: string): Promise<MySquad | null> {
    if (!supabase) return local.mine(userId)
    const [row] = await call<MySquadRow>('my_squad')
    return row
      ? {
          id: row.squad_id,
          name: row.name,
          joinCode: row.join_code,
          role: row.role,
          handle: row.handle,
          memberCount: row.member_count,
        }
      : null
  },

  async board(userId: string): Promise<SquadStanding[]> {
    if (!supabase) return local.board(userId)
    const rows = await call<BoardRow>('squad_board')
    return rows
      .map((row) => ({
        handle: row.handle,
        isMe: row.is_me,
        role: row.role,
        weeklyXp: row.weekly_xp,
        streak: row.streak,
        focusMode: row.focus_mode ?? null,
        focusStartedAt: row.focus_started_at ?? null,
        focusEndsAt: row.focus_ends_at ?? null,
        isFocusing: Boolean(row.is_focusing),
      }))
      .sort(byStanding)
  },

  async create(userId: string, name: string, handle: string): Promise<{ squadId: string; joinCode: string }> {
    if (!supabase) return local.create(userId, name, handle)
    const [row] = await call<{ squad_id: string; join_code: string }>('create_squad', {
      p_name: name,
      p_handle: handle,
    })
    if (!row) throw new Error('create_squad returned nothing')
    return { squadId: row.squad_id, joinCode: row.join_code }
  },

  async join(userId: string, code: string, handle: string): Promise<{ squadId: string; name: string }> {
    if (!supabase) return local.join(userId, code, handle)
    const [row] = await call<{
      joined: boolean
      squad_id: string | null
      name: string | null
      message: string | null
    }>('join_squad', { p_code: code, p_handle: handle })
    if (!row?.joined || !row.squad_id || !row.name) {
      throw new Error(row?.message ?? SQUAD_MESSAGES.wrongCode)
    }
    return { squadId: row.squad_id, name: row.name }
  },

  async leave(userId: string): Promise<void> {
    if (!supabase) return local.leave(userId)
    await call('leave_squad')
  },

  async remove(userId: string, handle: string): Promise<void> {
    if (!supabase) return local.remove(userId, handle)
    await call('remove_squad_member', { p_handle: handle })
  },

  async rename(userId: string, name: string): Promise<string> {
    if (!supabase) return local.rename(userId, name)
    const [stored] = await call<string>('rename_squad', { p_name: name })
    return stored ?? tidyName(name)
  },

  async newCode(userId: string): Promise<string> {
    if (!supabase) return local.newCode(userId)
    const [code] = await call<string>('new_squad_code')
    if (!code) throw new Error('new_squad_code returned nothing')
    return code
  },

  async setFocusStatus(userId: string, status: FocusStatusInput | null): Promise<void> {
    if (!supabase) return local.setFocusStatus(userId, status)
    await call('set_squad_focus_status', {
      p_mode: status?.mode ?? null,
      p_started_at: status?.startedAt ?? null,
      p_ends_at: status?.endsAt ?? null,
    })
  },

  async sendNudge(userId: string, targetHandle: string, kind: SquadNudgeKind): Promise<SquadNudge | void> {
    if (!supabase) return local.sendNudge(userId, targetHandle, kind)
    await call('send_squad_nudge', { p_target_handle: targetHandle, p_kind: kind })
  },

  async activityFeed(userId: string, limit = 15): Promise<SquadNudge[]> {
    if (!supabase) return local.activityFeed(userId, limit)
    const rows = await call<ActivityFeedRow>('squad_activity_feed', { p_limit: limit })
    return rows.map((row) => ({
      id: row.id,
      senderHandle: row.sender_handle,
      recipientHandle: row.recipient_handle,
      kind: row.kind,
      createdAt: row.created_at,
      isFromMe: row.is_from_me,
      isForMe: row.is_for_me,
    }))
  },

  async publicProfile(handle: string, viewerUserId?: string | null): Promise<PublicProfilePreview | null> {
    if (!supabase) return local.publicProfile(handle, viewerUserId)
    const [row] = await call<PublicProfileRow>('public_profile_by_handle', { p_handle: handle })
    return row
      ? {
          handle: row.handle,
          level: row.level,
          streak: row.streak,
          inSquad: row.in_squad,
          squadName: row.squad_name,
          isMe: row.is_me,
        }
      : null
  },

  async previewInvite(code: string, inviterHandle?: string | null): Promise<SquadInvitePreview | null> {
    if (!supabase) return local.previewInvite(code, inviterHandle)
    const [row] = await call<InvitePreviewRow>('preview_squad_invite', {
      p_code: code,
      p_inviter_handle: inviterHandle ?? null,
    })
    return row
      ? {
          squadName: row.squad_name,
          memberCount: row.member_count,
          maxMembers: row.max_members,
          isFull: row.is_full,
          inviterHandle: row.inviter_handle,
          inviterLevel: row.inviter_level,
          inviterStreak: row.inviter_streak,
        }
      : null
  },

  async sendInvite(userId: string, targetHandle: string): Promise<SquadInvitation | void> {
    if (!supabase) return local.sendInvite(userId, targetHandle)
    await call('send_squad_invite', { p_target_handle: targetHandle })
  },

  async invitations(userId: string): Promise<SquadInvitation[]> {
    if (!supabase) return local.invitations(userId)
    const rows = await call<MyInvitationRow>('my_squad_invitations')
    return rows.map((row) => ({
      id: row.id,
      direction: row.direction,
      squadName: row.squad_name,
      inviterHandle: row.inviter_handle,
      inviteeHandle: row.invitee_handle,
      memberCount: row.member_count,
      isFull: row.is_full,
      createdAt: row.created_at,
    }))
  },

  async respondInvite(
    userId: string,
    inviteId: string,
    action: 'accept' | 'decline',
    handle?: string,
  ): Promise<{ squadId: string; name: string } | null> {
    if (!supabase) return local.respondInvite(userId, inviteId, action, handle)
    const [row] = await call<{ squad_id: string; name: string }>('respond_squad_invite', {
      p_invite_id: inviteId,
      p_action: action,
      p_handle: handle ?? null,
    })
    return row ? { squadId: row.squad_id, name: row.name } : null
  },

  async cancelInvite(userId: string, inviteId: string): Promise<void> {
    if (!supabase) return local.cancelInvite(userId, inviteId)
    await call('cancel_squad_invite', { p_invite_id: inviteId })
  },
}
