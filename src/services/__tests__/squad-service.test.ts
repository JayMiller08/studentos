// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SQUAD_MESSAGES, studyWeek } from '@/lib/squads'
import { toDateKey } from '@/lib/utils'

const user = (n: string) => `00000000-0000-4000-8000-00000000000${n}`
const A = user('a')
const B = user('b')
const C = user('c')
const D = user('d')
const E = user('e')
const F = user('f')
const G = user('g')

beforeEach(() => {
  localStorage.clear()
  vi.resetModules()
})

async function demo() {
  vi.doMock('@/lib/supabase', () => ({ supabase: null, isSupabaseConfigured: false }))
  const { squadService } = await import('@/services/squad-service')
  const { localDb } = await import('@/lib/local-db')
  for (const id of [A, B, C, D, E, F, G]) {
    localDb.insert('profiles', {
      id,
      xp: 0,
      level: 1,
      current_streak: 0,
      longest_streak: 0,
      last_active_date: null,
      streak_freezes: 1,
    })
  }
  return { squadService, localDb }
}

describe('demo mode', () => {
  it('starts a squad with its owner in it', async () => {
    const { squadService } = await demo()
    const { joinCode } = await squadService.create(A, '  Focus   Crew ', 'ayanda')
    expect(joinCode).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/)
    expect(await squadService.mine(A)).toMatchObject({
      name: 'Focus Crew',
      role: 'owner',
      handle: 'ayanda',
      memberCount: 1,
      joinCode,
    })
    expect(await squadService.mine(B)).toBeNull()
  })

  it('refuses a second squad, a bad name and a bad handle', async () => {
    const { squadService } = await demo()
    await squadService.create(A, 'Crew', 'ayanda')
    await expect(squadService.create(A, 'Again', 'ayanda')).rejects.toThrow(SQUAD_MESSAGES.alreadyInToStart)
    await expect(squadService.create(B, 'x', 'bongani')).rejects.toThrow(SQUAD_MESSAGES.name)
    await expect(squadService.create(B, 'Stats', 'b!')).rejects.toThrow(SQUAD_MESSAGES.handle)
  })

  it('joins with a code up to six, then refuses when full', async () => {
    const { squadService } = await demo()
    const { joinCode } = await squadService.create(A, 'Crew', 'ayanda')
    const messy = `${joinCode.slice(0, 4).toLowerCase()}-${joinCode.slice(4)}`
    expect(await squadService.join(B, messy, 'bongani')).toMatchObject({ name: 'Crew' })
    for (const [who, handle] of [
      [C, 'chloe'],
      [D, 'dumi'],
      [E, 'emma'],
      [F, 'fezile'],
    ] as const) {
      await squadService.join(who, joinCode, handle)
    }
    expect((await squadService.mine(A))!.memberCount).toBe(6)
    await expect(squadService.join(G, joinCode, 'gugu')).rejects.toThrow(SQUAD_MESSAGES.full)
  })

  it('tracks live co-focus status and clears it on stop', async () => {
    const { squadService } = await demo()
    const { joinCode } = await squadService.create(A, 'Crew', 'ayanda')
    await squadService.join(B, joinCode, 'bongani')

    await squadService.setFocusStatus(B, {
      mode: 'pomodoro',
      startedAt: new Date().toISOString(),
      endsAt: new Date(Date.now() + 20 * 60_000).toISOString(),
    })
    let board = await squadService.board(A)
    expect(board.find((m) => m.handle === 'bongani')).toMatchObject({
      isFocusing: true,
      focusMode: 'pomodoro',
    })

    await squadService.setFocusStatus(B, null)
    board = await squadService.board(A)
    expect(board.find((m) => m.handle === 'bongani')).toMatchObject({
      isFocusing: false,
      focusMode: null,
    })
  })

  it('enforces template nudge cooldowns and populates the activity feed', async () => {
    const { squadService } = await demo()
    const { joinCode } = await squadService.create(A, 'Crew', 'ayanda')
    await squadService.join(B, joinCode, 'bongani')

    await squadService.sendNudge(A, 'bongani', 'cheer')
    await expect(squadService.sendNudge(A, 'bongani', 'focus_invite')).rejects.toThrow(SQUAD_MESSAGES.nudgeCooldown)
    await expect(squadService.sendNudge(A, 'ayanda', 'cheer')).rejects.toThrow(SQUAD_MESSAGES.nudgeSelf)

    const feed = await squadService.activityFeed(B)
    expect(feed).toHaveLength(1)
    expect(feed[0]).toMatchObject({
      senderHandle: 'ayanda',
      recipientHandle: 'bongani',
      kind: 'cheer',
      isForMe: true,
    })
  })

  it("builds the table from each member's own week", async () => {
    const { squadService, localDb } = await demo()
    const { joinCode } = await squadService.create(A, 'Crew', 'ayanda')
    await squadService.join(B, joinCode, 'bongani')
    const week = studyWeek()
    const inWeek = new Date(week.start.getTime() + 3_600_000).toISOString()
    const lastWeek = new Date(week.start.getTime() - 1000).toISOString()
    localDb.insert('xp_ledger', { user_id: B, event: 'pomodoro_completed', source_id: 'p1', amount: 50, created_at: inWeek })
    localDb.insert('xp_ledger', { user_id: B, event: 'habit_completed', source_id: 'old', amount: 5, created_at: lastWeek })
    localDb.insert('xp_ledger', { user_id: A, event: 'habit_completed', source_id: 'h1', amount: 5, created_at: inWeek })
    localDb.update('profiles', B, { current_streak: 6, last_active_date: toDateKey(new Date()) })

    const board = await squadService.board(B)
    expect(board.map((row) => row.handle)).toEqual(['bongani', 'ayanda'])
    expect(board[0]).toMatchObject({
      handle: 'bongani',
      isMe: true,
      role: 'member',
      weeklyXp: 50,
      streak: 6,
      isFocusing: false,
    })
    expect(board[1]).toMatchObject({ handle: 'ayanda', isMe: false, role: 'owner', weeklyXp: 5, streak: 0 })
  })
})

describe('with Supabase', () => {
  async function connected(reply: (name: string, args: unknown) => { data: unknown; error: unknown }) {
    const calls: Array<{ name: string; args: unknown }> = []
    const client = {
      rpc: async (name: string, args: unknown) => {
        calls.push({ name, args })
        return reply(name, args)
      },
    }
    vi.doMock('@/lib/supabase', () => ({ supabase: client, isSupabaseConfigured: true }))
    const { squadService } = await import('@/services/squad-service')
    const { DbError } = await import('@/services/db')
    return { squadService, calls, DbError }
  }

  it('reads standings with live focus columns from squad_board RPC', async () => {
    const { squadService, calls } = await connected((name) =>
      name === 'my_squad'
        ? { data: [{ squad_id: 's1', name: 'Crew', join_code: 'ABCDEFGH', role: 'member', handle: 'bongani', member_count: 2 }], error: null }
        : {
            data: [
              { handle: 'chloe', is_me: false, role: 'owner', weekly_xp: 40, streak: 2, focus_mode: 'pomodoro', focus_started_at: '2026-12-23T08:00:00Z', focus_ends_at: '2026-12-23T08:25:00Z', is_focusing: true },
              { handle: 'bongani', is_me: true, role: 'member', weekly_xp: 90, streak: 5, focus_mode: null, focus_started_at: null, focus_ends_at: null, is_focusing: false },
            ],
            error: null,
          },
    )
    expect(await squadService.mine(B)).toEqual({
      id: 's1',
      name: 'Crew',
      joinCode: 'ABCDEFGH',
      role: 'member',
      handle: 'bongani',
      memberCount: 2,
    })
    expect(await squadService.board(B)).toEqual([
      { handle: 'bongani', isMe: true, role: 'member', weeklyXp: 90, streak: 5, focusMode: null, focusStartedAt: null, focusEndsAt: null, isFocusing: false },
      { handle: 'chloe', isMe: false, role: 'owner', weeklyXp: 40, streak: 2, focusMode: 'pomodoro', focusStartedAt: '2026-12-23T08:00:00Z', focusEndsAt: '2026-12-23T08:25:00Z', isFocusing: true },
    ])
    expect(calls).toEqual([
      { name: 'my_squad', args: {} },
      { name: 'squad_board', args: {} },
    ])
  })

  it('calls set_squad_focus_status, send_squad_nudge, and squad_activity_feed RPCs', async () => {
    const { squadService, calls } = await connected(() => ({ data: [], error: null }))
    await squadService.setFocusStatus(A, { mode: 'deep_work', startedAt: '2026-12-23T08:00:00Z' })
    await squadService.sendNudge(A, 'chloe', 'focus_invite')
    await squadService.activityFeed(A, 10)
    expect(calls).toEqual([
      { name: 'set_squad_focus_status', args: { p_mode: 'deep_work', p_started_at: '2026-12-23T08:00:00Z', p_ends_at: null } },
      { name: 'send_squad_nudge', args: { p_target_handle: 'chloe', p_kind: 'focus_invite' } },
      { name: 'squad_activity_feed', args: { p_limit: 10 } },
    ])
  })

  it('keeps unexpected errors as DbError', async () => {
    const { squadService, DbError } = await connected(() => ({
      data: null,
      error: { message: 'permission denied for function squad_board', code: '42501' },
    }))
    await expect(squadService.board(B)).rejects.toBeInstanceOf(DbError)
  })
})

describe('bidirectional invitations & public handles (demo mode)', () => {
  it('claims unique handles, previews public profiles/invites without PII, and enforces invite rules', async () => {
    const { squadService } = await demo()
    const { profileService } = await import('@/services/profile-service')

    expect(await profileService.setHandle(A, 'ayanda')).toBe('ayanda')
    expect(await profileService.setHandle(B, 'bongani')).toBe('bongani')
    await expect(profileService.setHandle(C, 'AYANDA')).rejects.toThrow(SQUAD_MESSAGES.handleAlreadyTaken)

    const { joinCode } = await squadService.create(A, 'Focus Crew', 'ayanda')

    // Public profile preview (no email/full_name)
    const pub = await squadService.publicProfile('BONGANI', A)
    expect(pub).toMatchObject({
      handle: 'bongani',
      level: 1,
      xp: 0,
      streak: 0,
      inSquad: false,
      squadName: null,
      squadMemberCount: 0,
      isMe: false,
      isSquadmate: false,
      bannerTheme: 'aurora',
    })
    expect(pub).not.toHaveProperty('email')
    expect(pub).not.toHaveProperty('full_name')

    // Squad invite preview
    const preview = await squadService.previewInvite(joinCode, 'ayanda')
    expect(preview).toMatchObject({
      squadName: 'Focus Crew',
      memberCount: 1,
      maxMembers: 6,
      isFull: false,
      inviterHandle: 'ayanda',
    })

    // Self-invite and duplicate pending invite refusals
    await expect(squadService.sendInvite(A, 'ayanda')).rejects.toThrow(SQUAD_MESSAGES.inviteSelf)
    const invite = (await squadService.sendInvite(A, 'bongani'))!
    await expect(squadService.sendInvite(A, 'bongani')).rejects.toThrow(
      SQUAD_MESSAGES.inviteAlreadyPending('bongani'),
    )

    // Both outgoing and incoming lists show the pending invite
    expect((await squadService.invitations(A)).map((i) => i.direction)).toEqual(['outgoing'])
    expect((await squadService.invitations(B)).map((i) => i.direction)).toEqual(['incoming'])

    // Accept joins squad and clears pending invites
    const accepted = await squadService.respondInvite(B, invite.id, 'accept')
    expect(accepted).toMatchObject({ name: 'Focus Crew' })
    expect((await squadService.mine(B))?.name).toBe('Focus Crew')
    expect(await squadService.invitations(B)).toEqual([])
  })

  it('notifies the inviter when a squad invite is accepted and auto-connects them as friends', async () => {
    const { squadService, localDb } = await demo()
    const { profileService } = await import('@/services/profile-service')
    const { friendsService } = await import('@/services/friends-service')

    await profileService.setHandle(A, 'ayanda')
    await profileService.setHandle(B, 'bongani')
    await squadService.create(A, 'Focus Crew', 'ayanda')

    const invite = (await squadService.sendInvite(A, 'bongani'))!
    const inviteeNotifs = localDb.list<{ id: string; created_at: string; updated_at: string; title: string }>(
      'notifications',
      { filters: [{ column: 'user_id', op: 'eq', value: B }] },
    )
    expect(inviteeNotifs).toHaveLength(1)
    expect(inviteeNotifs[0]?.title).toContain('@ayanda invited you to Focus Crew')

    await squadService.respondInvite(B, invite.id, 'accept')

    // Inviter receives acceptance notification
    const inviterNotifs = localDb.list<{ id: string; created_at: string; updated_at: string; title: string; action_url: string }>(
      'notifications',
      { filters: [{ column: 'user_id', op: 'eq', value: A }] },
    )
    expect(inviterNotifs).toHaveLength(1)
    expect(inviterNotifs[0]?.title).toContain('@bongani accepted your squad invite')
    expect(inviterNotifs[0]?.action_url).toBe('/app/squad')

    // Both users are now connected as friends
    expect((await friendsService.list(A)).map((f) => f.handle)).toEqual(['bongani'])
    expect((await friendsService.list(B)).map((f) => f.handle)).toEqual(['ayanda'])
  })

  it('notifies squadmates when a member starts focusing, deduplicates heartbeats, and respects prefs', async () => {
    const { squadService, localDb } = await demo()
    const { joinCode } = await squadService.create(A, 'Focus Crew', 'ayanda')
    await squadService.join(B, joinCode, 'bongani')
    await squadService.join(C, joinCode, 'chloe')

    // C opts out of squad notifications
    localDb.update('profiles', C, {
      notification_prefs: {
        habits: true,
        study_reminders: true,
        streaks: true,
        squads: false,
        share_focus_status: true,
        email_digest: false,
        push_enabled: false,
      },
    })

    const startedAt = new Date().toISOString()
    await squadService.setFocusStatus(B, {
      mode: 'pomodoro',
      startedAt,
      endsAt: new Date(Date.now() + 25 * 60_000).toISOString(),
    })

    // A receives focus notification, B (sender) does not, C (opted out) does not
    const notifsA = localDb.list<{ id: string; created_at: string; updated_at: string; title: string; action_url: string }>(
      'notifications',
      { filters: [{ column: 'user_id', op: 'eq', value: A }] },
    )
    expect(notifsA).toHaveLength(1)
    expect(notifsA[0]?.title).toBe('@bongani started a Pomodoro')
    expect(notifsA[0]?.action_url).toBe('/app/focus')

    expect(
      localDb.list('notifications', { filters: [{ column: 'user_id', op: 'eq', value: B }] }),
    ).toHaveLength(0)
    expect(
      localDb.list('notifications', { filters: [{ column: 'user_id', op: 'eq', value: C }] }),
    ).toHaveLength(0)

    // 45s heartbeat of the same session must NOT send a duplicate notification
    await squadService.setFocusStatus(B, {
      mode: 'pomodoro',
      startedAt,
      endsAt: new Date(Date.now() + 24 * 60_000).toISOString(),
    })
    expect(
      localDb.list('notifications', { filters: [{ column: 'user_id', op: 'eq', value: A }] }),
    ).toHaveLength(1)

    // Stopping and immediately starting within the 15-minute cooldown must NOT spam
    await squadService.setFocusStatus(B, null)
    await squadService.setFocusStatus(B, {
      mode: 'deep_work',
      startedAt: new Date(Date.now() + 5_000).toISOString(),
    })
    expect(
      localDb.list('notifications', { filters: [{ column: 'user_id', op: 'eq', value: A }] }),
    ).toHaveLength(1)

    // Respecting caller's share_focus_status: false sends zero notifications
    localDb.update('profiles', A, {
      notification_prefs: {
        habits: true,
        study_reminders: true,
        streaks: true,
        squads: true,
        share_focus_status: false,
        email_digest: false,
        push_enabled: false,
      },
    })
    await squadService.setFocusStatus(A, {
      mode: 'deep_work',
      startedAt: new Date().toISOString(),
    })
    expect(
      localDb.list('notifications', { filters: [{ column: 'user_id', op: 'eq', value: B }] }),
    ).toHaveLength(0)
  })

  it('supports declining and cancelling pending invitations', async () => {
    const { squadService } = await demo()
    const { profileService } = await import('@/services/profile-service')
    await profileService.setHandle(A, 'ayanda')
    await profileService.setHandle(B, 'bongani')
    await profileService.setHandle(C, 'chloe')
    await squadService.create(A, 'Focus Crew', 'ayanda')

    const inviteB = (await squadService.sendInvite(A, 'bongani'))!
    await squadService.respondInvite(B, inviteB.id, 'decline')
    expect(await squadService.mine(B)).toBeNull()
    expect(await squadService.invitations(A)).toEqual([])

    const inviteC = (await squadService.sendInvite(A, 'chloe'))!
    await squadService.cancelInvite(A, inviteC.id)
    expect(await squadService.invitations(C)).toEqual([])
  })
})

describe('social profiles & kudos (demo mode)', () => {
  it('enforces self-kudos, 24h cooldown, daily cap, and creates a notification', async () => {
    const { squadService, localDb } = await demo()
    const { profileService } = await import('@/services/profile-service')
    const { PROFILE_KUDOS_MESSAGES } = await import('@/lib/profile-social')

    await profileService.setHandle(A, 'ayanda')
    await profileService.setHandle(B, 'bongani')

    await expect(squadService.sendKudos(A, 'ayanda', 'fire')).rejects.toThrow(PROFILE_KUDOS_MESSAGES.selfKudos)
    await squadService.sendKudos(A, 'bongani', 'fire')
    await expect(squadService.sendKudos(A, 'bongani', 'clap')).rejects.toThrow(PROFILE_KUDOS_MESSAGES.cooldown)

    const pub = await squadService.publicProfile('bongani', A)
    expect(pub?.kudosCounts).toMatchObject({ fire: 1, total: 1 })
    expect(pub?.viewerKudosToday).toBe('fire')

    const notifs = localDb.list<{ id: string; created_at: string; updated_at: string; user_id: string; kind: string }>(
      'notifications',
      {
        filters: [{ column: 'user_id', op: 'eq', value: B }],
      },
    )
    expect(notifs).toHaveLength(1)
    expect(notifs[0]?.kind).toBe('squad')
  })

  it('respects profile visibility toggles and hides squadMates from signed-out visitors', async () => {
    const { squadService, localDb } = await demo()
    const { profileService } = await import('@/services/profile-service')

    await profileService.setHandle(A, 'ayanda')
    await profileService.setHandle(B, 'bongani')
    const { joinCode } = await squadService.create(A, 'Focus Crew', 'ayanda')
    await squadService.join(B, joinCode, 'bongani')

    localDb.update('profiles', A, {
      profile_visibility: {
        show_heatmap: false,
        show_badges: false,
        show_focus_hours: false,
        show_activity: false,
      },
    })
    localDb.insert('study_sessions', {
      user_id: A,
      started_at: new Date().toISOString(),
      ended_at: new Date().toISOString(),
      minutes: 50,
      source: 'pomodoro',
      distractions: 0,
    })

    // Visitor sees hidden sections empty and no squadMates when logged out
    const anonView = await squadService.publicProfile('ayanda', null)
    expect(anonView?.heatmap).toEqual([])
    expect(anonView?.unlockedBadges).toEqual([])
    expect(anonView?.totalFocusMinutes).toBeNull()
    expect(anonView?.recentMilestones).toEqual([])
    expect(anonView?.squadMates).toEqual([])
    expect(anonView?.inSquad).toBe(true)
    expect(anonView?.squadMemberCount).toBe(2)

    // Signed-in teammate sees squadMates but still respects hidden sections
    const peerView = await squadService.publicProfile('ayanda', B)
    expect(peerView?.heatmap).toEqual([])
    expect(peerView?.totalFocusMinutes).toBeNull()
    expect(peerView?.squadMates.map((m) => m.handle)).toEqual(['bongani'])

    // Owner always sees their own data
    const ownerView = await squadService.publicProfile('ayanda', A)
    expect(ownerView?.totalFocusMinutes).toBe(50)
    expect(ownerView?.heatmap.length).toBeGreaterThan(0)
  })
})

describe('full squad lifecycle & edge cases (demo mode)', () => {
  it('supports rename, newCode, remove, and leave ownership handoff + cleanup', async () => {
    const { squadService, localDb } = await demo()
    const { joinCode } = await squadService.create(A, 'Crew', 'ayanda')
    await squadService.join(B, joinCode, 'bongani')
    await squadService.join(C, joinCode, 'chloe')

    // Rename rules
    await expect(squadService.rename(B, 'Hijack')).rejects.toThrow(SQUAD_MESSAGES.ownerOnly)
    await expect(squadService.rename(A, 'x')).rejects.toThrow(SQUAD_MESSAGES.name)
    expect(await squadService.rename(A, '  Deep   Focus  ')).toBe('Deep Focus')

    // Rotate join code invalidates old code
    await expect(squadService.newCode(B)).rejects.toThrow(SQUAD_MESSAGES.ownerOnly)
    const rotated = await squadService.newCode(A)
    expect(rotated).not.toBe(joinCode)
    await expect(squadService.join(D, joinCode, 'dumi')).rejects.toThrow(SQUAD_MESSAGES.wrongCode)

    // Remove rules
    await expect(squadService.remove(B, 'chloe')).rejects.toThrow(SQUAD_MESSAGES.ownerOnly)
    await expect(squadService.remove(A, 'ayanda')).rejects.toThrow(SQUAD_MESSAGES.removeSelf)
    await expect(squadService.remove(A, 'ghost')).rejects.toThrow(SQUAD_MESSAGES.noSuchHandle)
    await squadService.remove(A, 'chloe')
    expect((await squadService.mine(A))?.memberCount).toBe(2)

    // Send a nudge + invite so we verify cleanup when last member leaves
    await squadService.sendNudge(A, 'bongani', 'cheer')
    localDb.update('profiles', D, { handle: 'dumi' })
    await squadService.sendInvite(A, 'dumi')

    // Owner leaves -> longest-standing remaining member (B) becomes owner
    await squadService.leave(A)
    expect(await squadService.mine(A)).toBeNull()
    expect((await squadService.mine(B))?.role).toBe('owner')

    // Last member leaves -> squad closes and cleans up nudges/invitations
    await squadService.leave(B)
    expect(await squadService.mine(B)).toBeNull()
    expect(localDb.list('squads')).toHaveLength(0)
    expect(localDb.list('squad_nudges')).toHaveLength(0)
    expect(localDb.list('squad_invitations')).toHaveLength(0)
  })

  it('auto-claims profiles.handle when null without overwriting existing handles', async () => {
    const { squadService, localDb } = await demo()
    await squadService.create(A, 'Crew', 'first_claim')
    expect((localDb.get<{ id: string; created_at: string; updated_at: string; handle?: string }>('profiles', A))?.handle).toBe('first_claim')

    localDb.update('profiles', B, { handle: 'keep_mine' })
    const squad = (await squadService.mine(A))!
    await squadService.join(B, squad.joinCode, 'other_name')
    expect((localDb.get<{ id: string; created_at: string; updated_at: string; handle?: string }>('profiles', B))?.handle).toBe('keep_mine')

    // Collision with A's global handle leaves C's profile handle untouched
    await squadService.create(C, 'Crew Two', 'FIRST_CLAIM')
    expect((localDb.get<{ id: string; created_at: string; updated_at: string; handle?: string }>('profiles', C))?.handle).toBeUndefined()
  })

  it('respects share_focus_status: false on squad board', async () => {
    const { squadService, localDb } = await demo()
    const { joinCode } = await squadService.create(A, 'Crew', 'ayanda')
    await squadService.join(B, joinCode, 'bongani')
    await squadService.setFocusStatus(B, {
      mode: 'deep_work',
      startedAt: new Date().toISOString(),
    })
    localDb.update('profiles', B, {
      notification_prefs: {
        habits: true,
        study_reminders: true,
        streaks: true,
        squads: true,
        share_focus_status: false,
        email_digest: false,
        push_enabled: false,
      },
    })
    const board = await squadService.board(A)
    expect(board.find((m) => m.handle === 'bongani')).toMatchObject({
      isFocusing: false,
      focusMode: null,
    })
  })

  it('enforces wrong join-code hourly rate limit and daily nudge cap', async () => {
    const { squadService } = await demo()
    const { JOIN_FAILURES_PER_HOUR, NUDGE_DAILY_CAP } = await import('@/lib/squads')
    for (let i = 0; i < JOIN_FAILURES_PER_HOUR; i += 1) {
      await expect(squadService.join(A, 'ZZZZZZZZ', 'ayanda')).rejects.toThrow(SQUAD_MESSAGES.wrongCode)
    }
    await expect(squadService.join(A, 'ZZZZZZZZ', 'ayanda')).rejects.toThrow(SQUAD_MESSAGES.tooManyWrong)

    // Daily nudge cap across squadmates (backdate nothing — create 6 fresh targets via localDb)
    const { localDb } = await import('@/lib/local-db')
    const { joinCode } = await squadService.create(B, 'Crew', 'bongani')
    for (const [who, h] of [[C, 'chloe'], [D, 'dumi'], [E, 'emma'], [F, 'fezile'], [G, 'gugu']] as const) {
      await squadService.join(who, joinCode, h)
      await squadService.sendNudge(B, h, 'cheer')
    }
    // Insert 1 older nudge (>4h ago, <24h ago) to reach NUDGE_DAILY_CAP=6
    localDb.insert('squad_nudges', {
      squad_id: (await squadService.mine(B))!.id,
      sender_user_id: B,
      sender_handle: 'bongani',
      recipient_user_id: C,
      recipient_handle: 'chloe',
      kind: 'cheer',
      created_at: new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString(),
    })
    expect(NUDGE_DAILY_CAP).toBe(6)
    await expect(squadService.sendNudge(B, 'chloe', 'focus_invite')).rejects.toThrow(SQUAD_MESSAGES.nudgeCooldown)
  })
})

describe('remaining Supabase RPC delegations', () => {
  it('delegates rename, newCode, remove, leave, invites, and kudos cleanly', async () => {
    const calls: Array<{ name: string; args: unknown }> = []
    const client = {
      rpc: async (name: string, args: unknown) => {
        calls.push({ name, args })
        if (name === 'rename_squad') return { data: ['New Name'], error: null }
        if (name === 'new_squad_code') return { data: ['WXYZ2345'], error: null }
        if (name === 'my_squad_invitations') return { data: [], error: null }
        if (name === 'respond_squad_invite') return { data: [{ squad_id: 's1', name: 'Crew' }], error: null }
        if (name === 'send_profile_kudos') return { data: ['k1'], error: null }
        return { data: [], error: null }
      },
    }
    vi.doMock('@/lib/supabase', () => ({ supabase: client, isSupabaseConfigured: true }))
    const { squadService } = await import('@/services/squad-service')

    expect(await squadService.rename(A, 'New Name')).toBe('New Name')
    expect(await squadService.newCode(A)).toBe('WXYZ2345')
    await squadService.remove(A, 'bongani')
    await squadService.leave(A)
    await squadService.sendInvite(A, 'chloe')
    await squadService.invitations(A)
    expect(await squadService.respondInvite(B, 'inv-1', 'accept', 'bongani')).toEqual({
      squadId: 's1',
      name: 'Crew',
    })
    await squadService.cancelInvite(A, 'inv-1')
    expect(await squadService.sendKudos(A, 'bongani', 'fire')).toEqual({ id: 'k1', kind: 'fire' })

    expect(calls.map((c) => c.name)).toEqual([
      'rename_squad',
      'new_squad_code',
      'remove_squad_member',
      'leave_squad',
      'send_squad_invite',
      'my_squad_invitations',
      'respond_squad_invite',
      'cancel_squad_invite',
      'send_profile_kudos',
    ])
  })
})
