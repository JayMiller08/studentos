import {
  activityLevel,
  KUDOS_DAILY_CAP,
  KUDOS_TARGET_COOLDOWN_HOURS,
  normalizeBannerTheme,
  normalizeVisibility,
  PROFILE_KUDOS_MESSAGES,
  PROFILE_KUDOS_META,
  type HeatmapPoint,
} from '@/lib/profile-social'
import {
  FOCUS_NOTIFY_COOLDOWN_MINUTES,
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
import {
  activeSquadQuests,
  scaleSquadQuestTarget,
  SQUAD_QUEST_MESSAGES,
  SQUAD_SWEEP_QUEST_ID,
  SQUAD_SWEEP_REWARD,
  type SquadQuestMetric,
} from '@/lib/squad-quests'
import { effectiveStreak } from '@/lib/streak'
import { supabase } from '@/lib/supabase'
import { toDateKey } from '@/lib/utils'
import { byUser, DbError, rpc, SQUAD_FULL, table } from '@/services/db'
import { awardXpLocally } from '@/services/gamification-service'
import type {
  Achievement,
  AppNotification,
  BannerThemeId,
  HabitLog,
  Profile,
  ProfileKudosKind,
  ProfileVisibility,
  StudySession,
  XpLedgerEntry,
} from '@/types/models'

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

export interface SquadQuestContributor {
  handle: string
  amount: number
  isMe: boolean
}

export interface SquadQuestItem {
  id: string
  slot: 0 | 1 | 2
  title: string
  description: string
  metric: SquadQuestMetric
  perMemberTarget: number
  target: number
  reward: number
  progress: number
  myContribution: number
  claimed: boolean
  contributors: SquadQuestContributor[]
}

export interface SquadQuestSweep {
  id: string
  completedCount: number
  totalQuests: number
  reward: number
  canClaim: boolean
  hasContributed: boolean
  claimed: boolean
}

export interface SquadQuestsBoard {
  weekStart: string
  memberCount: number
  scaleCount: number
  quests: SquadQuestItem[]
  sweep: SquadQuestSweep
}

export interface SquadQuestClaimResult {
  claimed: boolean
  awarded: number
  totalXp: number
  newLevel: number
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

export interface PublicProfileBadge {
  badgeId: string
  unlockedAt: string
}

export interface ProfileKudosCounts {
  fire: number
  clap: number
  bolt: number
  target: number
  total: number
}

export interface ProfileMilestone {
  kind: 'badge' | 'kudos'
  id: string
  badgeId: string | null
  kudosKind: ProfileKudosKind | null
  senderHandle: string | null
  at: string
}

export interface PublicSquadMate {
  handle: string
  level: number
  streak: number
  isFocusing: boolean
  focusMode: SquadFocusMode | null
  avatarUrl: string | null
  avatarPreset: string | null
}

export interface PublicProfilePreview {
  handle: string
  level: number
  xp: number
  streak: number
  longestStreak: number
  inSquad: boolean
  squadName: string | null
  squadMemberCount: number
  isMe: boolean
  isSquadmate: boolean
  joinedAt: string
  avatarUrl: string | null
  avatarPreset: string | null
  bannerTheme: BannerThemeId
  bio: string | null
  statusEmoji: string | null
  statusText: string | null
  goals: string[]
  visibility: ProfileVisibility
  isFocusing: boolean
  focusMode: SquadFocusMode | null
  focusStartedAt: string | null
  focusEndsAt: string | null
  weekFocusMinutes: number | null
  totalFocusMinutes: number | null
  pinnedBadges: string[]
  unlockedBadges: PublicProfileBadge[]
  heatmap: Array<{ date: string; level: HeatmapPoint['level'] }>
  kudosCounts: ProfileKudosCounts
  viewerKudosToday: ProfileKudosKind | null
  recentMilestones: ProfileMilestone[]
  squadMates: PublicSquadMate[]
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
  focus_notified_at?: string | null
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

interface KudosRow {
  id: string
  sender_user_id: string
  recipient_user_id: string
  kind: ProfileKudosKind
  created_at: string
}

interface PublicProfileRow {
  handle: string
  level: number
  xp: number
  streak: number
  longest_streak: number
  in_squad: boolean
  squad_name: string | null
  squad_member_count: number
  is_me: boolean
  is_squadmate: boolean
  joined_at: string
  avatar_url: string | null
  avatar_preset: string | null
  banner_theme: string | null
  bio: string | null
  status_emoji: string | null
  status_text: string | null
  goals: string[] | null
  profile_visibility: Partial<ProfileVisibility> | null
  is_focusing: boolean
  focus_mode: SquadFocusMode | null
  focus_started_at: string | null
  focus_ends_at: string | null
  week_focus_minutes: number | null
  total_focus_minutes: number | null
  pinned_badges: string[] | null
  unlocked_badges: Array<{ badge_id: string; unlocked_at: string }> | null
  heatmap: Array<{ date: string; level: number }> | null
  kudos_counts: Partial<ProfileKudosCounts> | null
  viewer_kudos_today: ProfileKudosKind | null
  recent_milestones: Array<{
    kind: 'badge' | 'kudos'
    id: string
    badge_id: string | null
    kudos_kind: ProfileKudosKind | null
    sender_handle: string | null
    at: string
  }> | null
  squad_mates: Array<{
    handle: string
    level: number
    streak: number
    is_focusing: boolean
    focus_mode: SquadFocusMode | null
    avatar_url: string | null
    avatar_preset: string | null
  }> | null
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
const kudosTable = () => table<KudosRow>('profile_kudos')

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

async function maybeClaimLocalProfileHandle(userId: string, handle: string): Promise<void> {
  const all = await table<Profile>('profiles').list()
  const me = all.find((p) => p.id === userId)
  if (!me || me.handle) return
  const collision = all.some(
    (p) => p.id !== userId && p.handle && p.handle.toLowerCase() === handle.toLowerCase(),
  )
  if (collision) return
  await table<Profile>('profiles').update(userId, { handle })
}

async function settleAfterLeave(squadId: string): Promise<void> {
  const left = await membersOf(squadId)
  if (left.length === 0) {
    const [staleInvites, staleNudges] = await Promise.all([
      invitationsTable().list({ filters: [{ column: 'squad_id', op: 'eq', value: squadId }] }),
      nudges().list({ filters: [{ column: 'squad_id', op: 'eq', value: squadId }] }),
    ])
    await Promise.all([
      ...staleInvites.map((row) => invitationsTable().remove(row.id)),
      ...staleNudges.map((row) => nudges().remove(row.id)),
    ])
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
  const profile = await table<Profile>('profiles').get(row.user_id)
  const shareFocus = profile?.notification_prefs?.share_focus_status !== false
  const live = shareFocus && isLiveFocus(row)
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
  const ledger = await table<XpLedgerEntry>('xp_ledger').list({ filters: byUser(row.user_id) })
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
    await maybeClaimLocalProfileHandle(userId, handle.trim())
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
    await maybeClaimLocalProfileHandle(userId, wanted)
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

    if (!status) {
      await members().update(membership.id, {
        focus_mode: null,
        focus_started_at: null,
        focus_ends_at: null,
        focus_updated_at: null,
      })
      return
    }

    const callerProfile = await table<Profile>('profiles').get(userId)
    if (callerProfile?.notification_prefs?.share_focus_status === false) {
      await members().update(membership.id, {
        focus_mode: null,
        focus_started_at: null,
        focus_ends_at: null,
        focus_updated_at: null,
      })
      return
    }

    const nowMs = Date.now()
    const nowIso = new Date(nowMs).toISOString()
    const startedAt = status.startedAt || nowIso
    const wasActive = isLiveFocus(membership)
    const sameSession =
      wasActive &&
      membership.focus_mode === status.mode &&
      membership.focus_started_at === startedAt
    const notifiedMs = membership.focus_notified_at ? Date.parse(membership.focus_notified_at) : NaN
    const cooldownMs = FOCUS_NOTIFY_COOLDOWN_MINUTES * 60 * 1000
    const cooldownElapsed = !Number.isFinite(notifiedMs) || nowMs - notifiedMs >= cooldownMs
    const shouldNotify = !sameSession && cooldownElapsed

    await members().update(membership.id, {
      focus_mode: status.mode,
      focus_started_at: startedAt,
      focus_ends_at: status.endsAt ?? null,
      focus_updated_at: nowIso,
      ...(shouldNotify ? { focus_notified_at: nowIso } : {}),
    })

    if (shouldNotify) {
      const [squad, squadMembers, allProfiles] = await Promise.all([
        squads().get(membership.squad_id),
        membersOf(membership.squad_id),
        table<Profile>('profiles').list(),
      ])
      const profileById = new Map(allProfiles.map((p) => [p.id, p]))
      const modeLabel = status.mode === 'deep_work' ? 'deep work' : 'a Pomodoro'

      for (const mate of squadMembers) {
        if (mate.user_id === userId) continue
        const mateProfile = profileById.get(mate.user_id)
        if (!mateProfile || mateProfile.notification_prefs?.squads === false) continue
        await table<AppNotification>('notifications').insert({
          user_id: mate.user_id,
          kind: 'squad',
          title: `@${membership.handle} started ${modeLabel}`,
          body: `Join them in Focus Center to co-focus with ${squad?.name ?? 'your squad'}.`,
          action_url: '/app/focus',
          read_at: null,
          scheduled_for: null,
          sent_at: nowIso,
        })
      }
    }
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
    const allProfiles = await table<Profile>('profiles').list()
    const target = allProfiles.find((p) => p.handle?.toLowerCase() === clean)
    if (!target || !target.handle) return null

    const isMe = Boolean(viewerUserId && target.id === viewerUserId)
    const visibility = normalizeVisibility(target.profile_visibility)
    const showHeatmap = isMe || visibility.show_heatmap
    const showBadges = isMe || visibility.show_badges
    const showFocus = isMe || visibility.show_focus_hours
    const showActivity = isMe || visibility.show_activity
    const shareFocus = target.notification_prefs?.share_focus_status !== false

    const membership = await membershipOf(target.id)
    const squad = membership ? await squads().get(membership.squad_id) : null
    const squadMembers = squad ? await membersOf(squad.id) : []
    const isSquadmate = Boolean(
      viewerUserId && !isMe && squadMembers.some((m) => m.user_id === viewerUserId),
    )
    const live = Boolean(membership && shareFocus && isLiveFocus(membership))

    const profileById = new Map(allProfiles.map((p) => [p.id, p]))
    const squadMates: PublicSquadMate[] =
      viewerUserId && squad
        ? squadMembers
            .filter((m) => m.user_id !== target.id)
            .sort((a, b) => (a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : a.handle.localeCompare(b.handle)))
            .map((m) => {
              const mp = profileById.get(m.user_id)
              const mateLive =
                mp?.notification_prefs?.share_focus_status !== false && isLiveFocus(m)
              return {
                handle: m.handle,
                level: mp?.level ?? 1,
                streak: m.demo_streak ?? effectiveStreak(mp),
                isFocusing: mateLive,
                focusMode: mateLive ? (m.focus_mode ?? null) : null,
                avatarUrl: mp?.avatar_url ?? null,
                avatarPreset: mp?.avatar_preset ?? null,
              }
            })
        : []

    let weekFocusMinutes: number | null = null
    let totalFocusMinutes: number | null = null
    let unlockedBadges: PublicProfileBadge[] = []
    let heatmap: Array<{ date: string; level: HeatmapPoint['level'] }> = []
    const week = studyWeek()

    const [sessions, habitLogs, achievements, allKudos] = await Promise.all([
      showFocus || showHeatmap
        ? table<StudySession>('study_sessions').list({ filters: byUser(target.id) })
        : Promise.resolve([]),
      showHeatmap
        ? table<HabitLog>('habit_logs').list({ filters: byUser(target.id) })
        : Promise.resolve([]),
      showBadges || showActivity
        ? table<Achievement>('achievements').list({
            filters: byUser(target.id),
            orderBy: { column: 'unlocked_at', ascending: false },
          })
        : Promise.resolve([]),
      kudosTable().list({
        filters: [{ column: 'recipient_user_id', op: 'eq', value: target.id }],
        orderBy: { column: 'created_at', ascending: false },
      }),
    ])

    if (showFocus) {
      totalFocusMinutes = sessions.reduce((sum, s) => sum + Math.max(0, s.minutes), 0)
      const from = week.start.getTime()
      const to = week.end.getTime()
      weekFocusMinutes = sessions
        .filter((s) => {
          const ms = Date.parse(s.started_at)
          return ms >= from && ms < to
        })
        .reduce((sum, s) => sum + Math.max(0, s.minutes), 0)
    }

    if (showBadges) {
      unlockedBadges = achievements.map((a) => ({
        badgeId: a.badge_id,
        unlockedAt: a.unlocked_at,
      }))
    }

    if (showHeatmap) {
      const minsByDay = new Map<string, number>()
      for (const s of sessions) {
        if (s.minutes <= 0) continue
        const key = toDateKey(new Date(s.started_at))
        minsByDay.set(key, (minsByDay.get(key) ?? 0) + s.minutes)
      }
      const habitsByDay = new Map<string, number>()
      for (const h of habitLogs) {
        habitsByDay.set(h.log_date, (habitsByDay.get(h.log_date) ?? 0) + 1)
      }
      const allDays = new Set([...minsByDay.keys(), ...habitsByDay.keys()])
      heatmap = [...allDays]
        .sort()
        .map((date) => ({
          date,
          level: activityLevel(minsByDay.get(date) ?? 0, habitsByDay.get(date) ?? 0),
        }))
        .filter((pt) => pt.level > 0)
    }

    const kudosCounts: ProfileKudosCounts = { fire: 0, clap: 0, bolt: 0, target: 0, total: 0 }
    for (const row of allKudos) {
      kudosCounts[row.kind] = (kudosCounts[row.kind] ?? 0) + 1
      kudosCounts.total += 1
    }

    const dayAgo = Date.now() - KUDOS_TARGET_COOLDOWN_HOURS * 60 * 60 * 1000
    const viewerKudosToday =
      viewerUserId && !isMe
        ? (allKudos.find(
            (row) => row.sender_user_id === viewerUserId && Date.parse(row.created_at) > dayAgo,
          )?.kind ?? null)
        : null

    let recentMilestones: ProfileMilestone[] = []
    if (showActivity) {
      const badgeEvents: ProfileMilestone[] = showBadges
        ? achievements.map((a) => ({
            kind: 'badge',
            id: a.id,
            badgeId: a.badge_id,
            kudosKind: null,
            senderHandle: null,
            at: a.unlocked_at,
          }))
        : []
      const kudosEvents: ProfileMilestone[] = allKudos.map((k) => ({
        kind: 'kudos',
        id: k.id,
        badgeId: null,
        kudosKind: k.kind,
        senderHandle: profileById.get(k.sender_user_id)?.handle ?? null,
        at: k.created_at,
      }))
      recentMilestones = [...badgeEvents, ...kudosEvents]
        .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
        .slice(0, 8)
    }

    return {
      handle: target.handle,
      level: target.level,
      xp: target.xp ?? 0,
      streak: effectiveStreak(target),
      longestStreak: Math.max(target.longest_streak ?? 0, effectiveStreak(target)),
      inSquad: Boolean(squad),
      squadName: squad?.name ?? null,
      squadMemberCount: squadMembers.length,
      isMe,
      isSquadmate,
      joinedAt: target.created_at,
      avatarUrl: target.avatar_url ?? null,
      avatarPreset: target.avatar_preset ?? null,
      bannerTheme: normalizeBannerTheme(target.banner_theme),
      bio: target.bio ?? null,
      statusEmoji: target.status_emoji ?? null,
      statusText: target.status_text ?? null,
      goals: Array.isArray(target.goals) ? target.goals : [],
      visibility,
      isFocusing: live,
      focusMode: live ? (membership?.focus_mode ?? null) : null,
      focusStartedAt: live ? (membership?.focus_started_at ?? null) : null,
      focusEndsAt: live ? (membership?.focus_ends_at ?? null) : null,
      weekFocusMinutes,
      totalFocusMinutes,
      pinnedBadges: showBadges ? (target.pinned_badges ?? []).slice(0, 3) : [],
      unlockedBadges,
      heatmap,
      kudosCounts,
      viewerKudosToday,
      recentMilestones,
      squadMates,
    }
  },

  async sendKudos(
    userId: string,
    targetHandle: string,
    kind: ProfileKudosKind,
  ): Promise<{ id: string; kind: ProfileKudosKind }> {
    if (!(kind in PROFILE_KUDOS_META)) {
      throw new Error(PROFILE_KUDOS_MESSAGES.invalidKind)
    }
    const clean = targetHandle.trim().toLowerCase()
    const allProfiles = await table<Profile>('profiles').list()
    const target = allProfiles.find((p) => p.handle?.toLowerCase() === clean)
    if (!target) throw new Error(SQUAD_MESSAGES.noUserWithHandle)
    if (target.id === userId) throw new Error(PROFILE_KUDOS_MESSAGES.selfKudos)

    const existing = await kudosTable().list({
      filters: [{ column: 'sender_user_id', op: 'eq', value: userId }],
    })
    const now = Date.now()
    const cooldownMs = KUDOS_TARGET_COOLDOWN_HOURS * 60 * 60 * 1000
    const recentToTarget = existing.some(
      (row) => row.recipient_user_id === target.id && now - Date.parse(row.created_at) < cooldownMs,
    )
    if (recentToTarget) throw new Error(PROFILE_KUDOS_MESSAGES.cooldown)

    const sentLastDay = existing.filter((row) => now - Date.parse(row.created_at) < cooldownMs).length
    if (sentLastDay >= KUDOS_DAILY_CAP) throw new Error(PROFILE_KUDOS_MESSAGES.dailyCap)

    const inserted = await kudosTable().insert({
      sender_user_id: userId,
      recipient_user_id: target.id,
      kind,
    })

    const sender = allProfiles.find((p) => p.id === userId)
    if (target.notification_prefs?.squads !== false) {
      const meta = PROFILE_KUDOS_META[kind]
      await table<AppNotification>('notifications').insert({
        user_id: target.id,
        kind: 'squad',
        title: `${meta.emoji} @${sender?.handle ?? 'A student'} sent you kudos`,
        body: 'Open your profile to see your latest milestones and reactions.',
        action_url: '/app/profile',
        read_at: null,
        scheduled_for: null,
        sent_at: new Date().toISOString(),
      })
    }

    return { id: inserted.id, kind: inserted.kind }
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

    if (target.notification_prefs?.squads !== false) {
      await table<AppNotification>('notifications').insert({
        user_id: target.id,
        kind: 'squad',
        title: `@${me.handle} invited you to ${squad.name}`,
        body: 'Open Squads or Notifications to accept or decline the invitation.',
        action_url: '/app/squad',
        read_at: null,
        scheduled_for: null,
        sent_at: new Date().toISOString(),
      })
    }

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
    await maybeClaimLocalProfileHandle(userId, wanted)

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

    // Auto-connect inviter and invitee as friends and notify the inviter.
    if (invite.inviter_user_id !== userId) {
      const friendships = table<{
        id: string
        requester_user_id: string
        addressee_user_id: string
        status: 'pending' | 'accepted' | 'declined' | 'cancelled'
        responded_at: string | null
      }>('friendships')
      const allFriendships = await friendships.list()
      const existing = allFriendships.find(
        (f) =>
          (f.status === 'pending' || f.status === 'accepted') &&
          ((f.requester_user_id === invite.inviter_user_id && f.addressee_user_id === userId) ||
            (f.requester_user_id === userId && f.addressee_user_id === invite.inviter_user_id)),
      )
      if (existing) {
        if (existing.status === 'pending') {
          await friendships.update(existing.id, { status: 'accepted', responded_at: nowIso })
        }
      } else {
        await friendships.insert({
          requester_user_id: invite.inviter_user_id,
          addressee_user_id: userId,
          status: 'accepted',
          responded_at: nowIso,
        })
      }

      const inviterProfile = await table<Profile>('profiles').get(invite.inviter_user_id)
      if (inviterProfile && inviterProfile.notification_prefs?.squads !== false) {
        await table<AppNotification>('notifications').insert({
          user_id: invite.inviter_user_id,
          kind: 'squad',
          title: `@${wanted} accepted your squad invite`,
          body: `@${wanted} joined ${squad.name}.`,
          action_url: '/app/squad',
          read_at: null,
          scheduled_for: null,
          sent_at: nowIso,
        })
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

  async quests(userId: string): Promise<SquadQuestsBoard> {
    const me = await membershipOf(userId)
    if (!me) throw new Error(SQUAD_QUEST_MESSAGES.notInSquad)

    const squadMembers = await membersOf(me.squad_id)
    const memberCount = squadMembers.length
    const scaleCount = Math.max(3, memberCount)
    const now = new Date()
    const week = studyWeek(now)
    const active = activeSquadQuests(now)

    const [allSessions, allLedger] = await Promise.all([
      table<StudySession>('study_sessions').list(),
      table<XpLedgerEntry>('xp_ledger').list(),
    ])

    const startMs = week.start.getTime()
    const endMs = week.end.getTime()

    const contributionOf = (member: MemberRow, metric: SquadQuestMetric): number => {
      const memberSessions = allSessions.filter((s) => {
        if (s.user_id !== member.user_id) return false
        const ms = Date.parse(s.started_at)
        return ms >= startMs && ms < endMs
      })
      const memberLedger = allLedger.filter((l) => {
        if (l.user_id !== member.user_id) return false
        const ms = Date.parse(l.created_at)
        return ms >= startMs && ms < endMs
      })

      const isSyntheticPeer =
        member.user_id !== userId && memberSessions.length === 0 && memberLedger.length === 0

      if (metric === 'focus_minutes') {
        if (isSyntheticPeer) return Math.round((member.demo_weekly_xp ?? 0) * 0.45)
        return memberSessions.reduce((sum, s) => sum + Math.max(0, s.minutes), 0)
      }
      if (metric === 'active_days') {
        if (isSyntheticPeer) return Math.min(5, Math.max(0, member.demo_streak ?? 0))
        const days = new Set<string>()
        for (const l of memberLedger) {
          if (
            l.event === 'quest_claimed' ||
            l.event === 'squad_quest_claimed' ||
            l.event === 'badge_unlocked'
          ) {
            continue
          }
          days.add(toDateKey(new Date(l.created_at)))
        }
        for (const s of memberSessions) {
          if (s.minutes > 0) days.add(toDateKey(new Date(s.started_at)))
        }
        return days.size
      }
      // weekly_xp
      if (isSyntheticPeer) return member.demo_weekly_xp ?? 0
      return memberLedger
        .filter((l) => l.event !== 'quest_claimed' && l.event !== 'squad_quest_claimed')
        .reduce((sum, l) => sum + l.amount, 0)
    }

    const myClaims = new Set(
      allLedger
        .filter((l) => l.user_id === userId && l.event === 'squad_quest_claimed' && l.source_id)
        .map((l) => l.source_id!),
    )

    let completedCount = 0
    let hasContributed = false

    const quests: SquadQuestItem[] = active.map((def) => {
      const target = scaleSquadQuestTarget(def.perMemberTarget, memberCount)
      const contributors: SquadQuestContributor[] = squadMembers
        .map((m) => ({
          handle: m.handle,
          amount: contributionOf(m, def.metric),
          isMe: m.user_id === userId,
        }))
        .sort((a, b) => b.amount - a.amount || a.handle.toLowerCase().localeCompare(b.handle.toLowerCase()))

      const progress = contributors.reduce((sum, c) => sum + c.amount, 0)
      const myContribution = contributors.find((c) => c.isMe)?.amount ?? 0
      if (progress >= target) completedCount += 1
      if (myContribution > 0) hasContributed = true

      return {
        id: def.id,
        slot: def.slot,
        title: def.title,
        description: def.description,
        metric: def.metric,
        perMemberTarget: def.perMemberTarget,
        target,
        reward: def.reward,
        progress,
        myContribution,
        claimed: myClaims.has(`${week.key}:${def.id}`),
        contributors,
      }
    })

    const sweepClaimed = myClaims.has(`${week.key}:${SQUAD_SWEEP_QUEST_ID}`)

    return {
      weekStart: week.key,
      memberCount,
      scaleCount,
      quests,
      sweep: {
        id: SQUAD_SWEEP_QUEST_ID,
        completedCount,
        totalQuests: quests.length,
        reward: SQUAD_SWEEP_REWARD,
        canClaim: completedCount >= quests.length && hasContributed && !sweepClaimed,
        hasContributed,
        claimed: sweepClaimed,
      },
    }
  },

  async claimQuest(userId: string, questId: string): Promise<SquadQuestClaimResult> {
    const board = await local.quests(userId)
    let reward = 0

    if (questId === SQUAD_SWEEP_QUEST_ID) {
      if (board.sweep.completedCount < board.sweep.totalQuests) {
        throw new Error(SQUAD_QUEST_MESSAGES.sweepNotReady)
      }
      if (!board.sweep.hasContributed) {
        throw new Error(SQUAD_QUEST_MESSAGES.mustContribute)
      }
      reward = SQUAD_SWEEP_REWARD
    } else {
      const quest = board.quests.find((q) => q.id === questId)
      if (!quest) throw new Error(SQUAD_QUEST_MESSAGES.notThisWeek)
      if (quest.progress < quest.target) throw new Error(SQUAD_QUEST_MESSAGES.notDoneYet)
      if (quest.myContribution <= 0) throw new Error(SQUAD_QUEST_MESSAGES.mustContribute)
      reward = quest.reward
    }

    const res = await awardXpLocally(
      userId,
      'squad_quest_claimed',
      `${board.weekStart}:${questId}`,
      reward,
    )
    return {
      claimed: res.awarded > 0,
      awarded: res.awarded,
      totalXp: res.totalXp,
      newLevel: res.level,
    }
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
    if (!row) return null
    return {
      handle: row.handle,
      level: row.level,
      xp: row.xp ?? 0,
      streak: row.streak,
      longestStreak: row.longest_streak ?? row.streak,
      inSquad: row.in_squad,
      squadName: row.squad_name,
      squadMemberCount: row.squad_member_count ?? 0,
      isMe: row.is_me,
      isSquadmate: Boolean(row.is_squadmate),
      joinedAt: row.joined_at,
      avatarUrl: row.avatar_url ?? null,
      avatarPreset: row.avatar_preset ?? null,
      bannerTheme: normalizeBannerTheme(row.banner_theme),
      bio: row.bio ?? null,
      statusEmoji: row.status_emoji ?? null,
      statusText: row.status_text ?? null,
      goals: Array.isArray(row.goals) ? row.goals : [],
      visibility: normalizeVisibility(row.profile_visibility),
      isFocusing: Boolean(row.is_focusing),
      focusMode: row.focus_mode ?? null,
      focusStartedAt: row.focus_started_at ?? null,
      focusEndsAt: row.focus_ends_at ?? null,
      weekFocusMinutes: row.week_focus_minutes ?? null,
      totalFocusMinutes: row.total_focus_minutes ?? null,
      pinnedBadges: Array.isArray(row.pinned_badges) ? row.pinned_badges.slice(0, 3) : [],
      unlockedBadges: Array.isArray(row.unlocked_badges)
        ? row.unlocked_badges.map((b) => ({ badgeId: b.badge_id, unlockedAt: b.unlocked_at }))
        : [],
      heatmap: Array.isArray(row.heatmap)
        ? row.heatmap.map((pt) => ({
            date: pt.date,
            level: Math.max(0, Math.min(4, Math.round(pt.level))) as HeatmapPoint['level'],
          }))
        : [],
      kudosCounts: {
        fire: row.kudos_counts?.fire ?? 0,
        clap: row.kudos_counts?.clap ?? 0,
        bolt: row.kudos_counts?.bolt ?? 0,
        target: row.kudos_counts?.target ?? 0,
        total: row.kudos_counts?.total ?? 0,
      },
      viewerKudosToday: row.viewer_kudos_today ?? null,
      recentMilestones: Array.isArray(row.recent_milestones)
        ? row.recent_milestones.map((m) => ({
            kind: m.kind,
            id: m.id,
            badgeId: m.badge_id ?? null,
            kudosKind: m.kudos_kind ?? null,
            senderHandle: m.sender_handle ?? null,
            at: m.at,
          }))
        : [],
      squadMates: Array.isArray(row.squad_mates)
        ? row.squad_mates.map((mate) => ({
            handle: mate.handle,
            level: mate.level ?? 1,
            streak: mate.streak ?? 0,
            isFocusing: Boolean(mate.is_focusing),
            focusMode: mate.focus_mode ?? null,
            avatarUrl: mate.avatar_url ?? null,
            avatarPreset: mate.avatar_preset ?? null,
          }))
        : [],
    }
  },

  async sendKudos(
    userId: string,
    targetHandle: string,
    kind: ProfileKudosKind,
  ): Promise<{ id: string; kind: ProfileKudosKind }> {
    if (!supabase) return local.sendKudos(userId, targetHandle, kind)
    const [id] = await call<string>('send_profile_kudos', {
      p_target_handle: targetHandle,
      p_kind: kind,
    })
    return { id: id ?? '', kind }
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

  async quests(userId: string): Promise<SquadQuestsBoard> {
    if (!supabase) return local.quests(userId)
    const [board] = await call<SquadQuestsBoard>('squad_quests')
    if (!board) throw new Error(SQUAD_QUEST_MESSAGES.notInSquad)
    return board
  },

  async claimQuest(userId: string, questId: string): Promise<SquadQuestClaimResult> {
    if (!supabase) return local.claimQuest(userId, questId)
    const [row] = await call<{
      claimed: boolean
      awarded: number
      total_xp: number
      new_level: number
    }>('claim_squad_quest', { p_quest_id: questId })
    return {
      claimed: Boolean(row?.claimed),
      awarded: row?.awarded ?? 0,
      totalXp: row?.total_xp ?? 0,
      newLevel: row?.new_level ?? 1,
    }
  },
}
